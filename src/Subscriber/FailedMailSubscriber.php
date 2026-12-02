<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Subscriber;

use Frosh\MailArchive\Content\MailArchive\MailArchiveEntity;
use Frosh\MailArchive\Services\FlowReplayPayload;
use Frosh\MailArchive\Services\MailErrorClassifier;
use Frosh\MailArchive\Services\MailSender;
use Frosh\MailArchive\Services\MailTriggerResolver;
use Frosh\MailArchive\Services\SourceMailResolver;
use Psr\Log\LoggerInterface;
use Shopware\Core\Content\MailTemplate\Service\Event\MailErrorEvent;
use Shopware\Core\Framework\Api\Context\SystemSource;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\DataAbstractionLayer\EntityCollection;
use Shopware\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopware\Core\Framework\Uuid\Uuid;
use Shopware\Core\System\SystemConfig\SystemConfigService;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\Mime\Address;
use Symfony\Component\Mime\Email;

/**
 * Archives mails that never reached the transport (render failed, empty body) as failed,
 * and adds the error text to the archived mail when the transport failed.
 */
class FailedMailSubscriber implements EventSubscriberInterface
{
    public const CONFIG_ARCHIVE_FAILED_MAILS = 'FroshPlatformMailArchive.config.archiveFailedMails';

    private const SUBJECT_MAX_LENGTH = 998;

    /**
     * @param EntityRepository<EntityCollection<MailArchiveEntity>> $froshMailArchiveRepository
     */
    public function __construct(
        private readonly EntityRepository $froshMailArchiveRepository,
        private readonly SystemConfigService $systemConfigService,
        private readonly MailTriggerResolver $triggerResolver,
        private readonly SourceMailResolver $sourceMailResolver,
        private readonly LoggerInterface $logger,
    ) {
    }

    public static function getSubscribedEvents(): array
    {
        return [
            MailErrorEvent::class => 'onMailError',
        ];
    }

    public function onMailError(MailErrorEvent $event): void
    {
        try {
            match (MailErrorClassifier::classify($event)) {
                MailErrorClassifier::RENDER_FAILED, MailErrorClassifier::BODY_EMPTY => $this->archiveFailedMail($event),
                MailErrorClassifier::TRANSPORT_FAILED => $this->addTransportError($event),
                default => null,
            };
        } catch (\Throwable $e) {
            // Archiving must never break sending mails
            $this->logger->error('Mail archive could not store the failed mail: ' . $e->getMessage(), ['exception' => $e]);
        }
    }

    private function archiveFailedMail(MailErrorEvent $event): void
    {
        $data = MailErrorClassifier::getData($event);
        $mail = MailErrorClassifier::getMail($event);
        $salesChannelId = $this->getId($data['salesChannelId'] ?? null) ?? $this->getId(MailErrorClassifier::getSalesChannelId($event));

        if (!$this->isEnabled($salesChannelId)) {
            return;
        }

        $context = new Context(new SystemSource());
        $trigger = $this->triggerResolver->resolve();

        $this->froshMailArchiveRepository->create([
            [
                'id' => Uuid::randomHex(),
                'sender' => $mail instanceof Email && $mail->getFrom() !== [] ? $this->convertAddresses($mail->getFrom()) : $this->getSender($data, $salesChannelId),
                'receiver' => $mail instanceof Email && $mail->getTo() !== [] ? $this->convertAddresses($mail->getTo()) : $this->normalizeAddresses($data['recipients'] ?? null),
                'cc' => $this->normalizeAddresses($data['recipientsCc'] ?? null),
                'bcc' => $this->normalizeAddresses($data['recipientsBcc'] ?? null),
                'subject' => $this->getSubject($mail, $data),
                'transportState' => MailSender::TRANSPORT_STATE_FAILED,
                'errorMessage' => MailErrorClassifier::getErrorMessage($event),
                'flowReplay' => FlowReplayPayload::fromMailData($data),
                'salesChannelId' => $salesChannelId,
                'customerId' => $this->getId($data['customerId'] ?? null),
                'orderId' => $this->getId($data['orderId'] ?? null),
                'flowId' => $this->getId($data['flowId'] ?? null),
                'mailTemplateId' => $this->getId($data['templateId'] ?? $data['mailTemplateId'] ?? null),
                'sourceMailId' => $this->sourceMailResolver->resolve($context),
                'triggerType' => $trigger['type'],
                'triggerDetail' => $trigger['detail'],
                'triggerUserId' => $trigger['userId'],
            ],
        ], $context);
    }

    /**
     * The mail was archived by MailSender before the transport failed. Only the error text is added;
     * the transport subscriber may already have written the same SMTP error.
     */
    private function addTransportError(MailErrorEvent $event): void
    {
        $mail = MailErrorClassifier::getMail($event);
        $archiveId = $mail instanceof Email ? MailErrorClassifier::getArchiveId($mail) : null;
        if ($archiveId === null || !Uuid::isValid($archiveId)) {
            return;
        }

        $context = new Context(new SystemSource());
        $archive = $this->froshMailArchiveRepository->search(new Criteria([$archiveId]), $context)->getEntities()->first();
        if (!$archive instanceof MailArchiveEntity) {
            return;
        }

        $existing = trim((string) $archive->getErrorMessage());
        $message = MailErrorClassifier::getErrorMessage($event);
        $rootMessage = MailErrorClassifier::getRootMessage($event->getThrowable());
        $known = $existing !== '' && (str_contains($existing, $message) || ($rootMessage !== '' && str_contains($existing, $rootMessage)));

        $update = ['id' => $archiveId];
        if (!$known) {
            $update['errorMessage'] = $existing === '' ? $message : $existing . "\n" . $message;
        }

        // A synchronous transport exception does not always reach the transport subscriber
        if ($archive->getTransportState() === MailSender::TRANSPORT_STATE_PENDING) {
            $update['transportState'] = MailSender::TRANSPORT_STATE_FAILED;
        }

        if (\count($update) > 1) {
            $this->froshMailArchiveRepository->update([$update], $context);
        }
    }

    /**
     * Default on: only an explicit "off" disables it, also before the configuration was ever saved.
     */
    private function isEnabled(?string $salesChannelId): bool
    {
        return $this->systemConfigService->get(self::CONFIG_ARCHIVE_FAILED_MAILS, $salesChannelId) !== false;
    }

    /**
     * @param array<string, mixed> $data
     */
    private function getSubject(?Email $mail, array $data): string
    {
        $subject = $mail?->getSubject();
        if (!\is_string($subject) || trim($subject) === '') {
            // Rendered if rendering the subject worked, otherwise the template
            $subject = \is_string($data['subject'] ?? null) ? $data['subject'] : '';
        }

        $subject = trim($subject);

        return $subject === '' ? '-' : mb_substr($subject, 0, self::SUBJECT_MAX_LENGTH);
    }

    /**
     * Same order as MailService::getSender(): the mail data, then the shop's address.
     *
     * @param array<string, mixed> $data
     *
     * @return array<string, string>
     */
    private function getSender(array $data, ?string $salesChannelId): array
    {
        $address = $data['senderMail'] ?? $data['senderEmail'] ?? null;
        if (!\is_string($address) || trim($address) === '') {
            $address = trim($this->systemConfigService->getString('core.basicInformation.email', $salesChannelId))
                ?: trim($this->systemConfigService->getString('core.mailerSettings.senderAddress', $salesChannelId));
        }

        $address = trim($address);
        if ($address === '') {
            return [];
        }

        $name = $data['senderName'] ?? null;

        return [$address => \is_string($name) ? $name : ''];
    }

    /**
     * @param Address[] $addresses
     *
     * @return array<string, string>
     */
    private function convertAddresses(array $addresses): array
    {
        $list = [];
        foreach ($addresses as $address) {
            $list[$address->getAddress()] = $address->getName();
        }

        return $list;
    }

    /**
     * Mail data lists addresses as "mail => name", as a list of mails, or as one string.
     *
     * @return array<string, string>
     */
    private function normalizeAddresses(mixed $addresses): array
    {
        if (\is_string($addresses)) {
            $addresses = [$addresses];
        }

        if (!\is_array($addresses)) {
            return [];
        }

        $list = [];
        foreach ($addresses as $key => $value) {
            if (\is_int($key)) {
                if (\is_string($value) && trim($value) !== '') {
                    $list[trim($value)] = '';
                }

                continue;
            }

            $list[$key] = \is_string($value) ? $value : '';
        }

        return $list;
    }

    private function getId(mixed $value): ?string
    {
        return \is_string($value) && Uuid::isValid($value) ? $value : null;
    }
}
