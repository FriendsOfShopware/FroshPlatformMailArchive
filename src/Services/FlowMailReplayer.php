<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Services;

use Frosh\MailArchive\Content\MailArchive\MailArchiveException;
use Psr\Log\LoggerInterface;
use Shopware\Core\Content\Flow\Dispatching\Action\FlowAction;
use Shopware\Core\Content\Flow\Dispatching\Action\SendMailAction;
use Shopware\Core\Content\Flow\Dispatching\FlowFactory;
use Shopware\Core\Content\Flow\Dispatching\FlowState;
use Shopware\Core\Content\MailTemplate\Service\Event\MailErrorEvent;
use Shopware\Core\Content\MailTemplate\Service\Event\MailSentEvent;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\EventDispatcher\EventDispatcherInterface;
use Symfony\Component\Mime\Address;

/**
 * The only place that touches Shopware's internal flow classes (FlowFactory, SendMailAction).
 * Everything that can go wrong with them ends in a MailArchiveException, never in an unhandled error.
 *
 * SendMailAction::handleFlow() reports nothing: it returns silently without a template or recipient
 * and logs exceptions of the mail service. So the replayer listens to MailSentEvent and MailErrorEvent
 * while it runs to learn what happened. It registers these listeners only for the duration of a replay
 * and is no event subscriber: as one, the container would build it for every mail sent by the shop.
 *
 * The mail action is typed as FlowAction because other plugins decorate the service SendMailAction
 * with classes that only extend FlowAction (for example Pickware's ZUGFeRD attachment decorator).
 */
class FlowMailReplayer implements FlowMailReplayerInterface
{
    private bool $recording = false;

    private bool $sent = false;

    private ?string $error = null;

    public function __construct(
        private readonly ReplayContextFactory $contextFactory,
        private readonly LoggerInterface $logger,
        private readonly EventDispatcherInterface $eventDispatcher,
        private readonly ?FlowFactory $flowFactory = null,
        #[Autowire(service: SendMailAction::class)]
        private readonly ?FlowAction $sendMailAction = null,
    ) {
    }

    public function onMailSent(MailSentEvent $event): void
    {
        if ($this->recording) {
            $this->sent = true;
        }
    }

    public function onMailError(MailErrorEvent $event): void
    {
        if (!$this->recording || $this->error !== null) {
            return;
        }

        if (MailErrorClassifier::classify($event) !== MailErrorClassifier::IGNORE) {
            $this->error = MailErrorClassifier::getErrorMessage($event);
        }
    }

    public function replay(array $payload, ?array $recipients): void
    {
        if ($this->flowFactory === null || $this->sendMailAction === null) {
            throw MailArchiveException::rerenderUnavailable('this Shopware version does not provide the flow services');
        }

        if (!FlowReplayPayload::isValid($payload)) {
            throw MailArchiveException::rerenderUnavailable('the stored flow data is incomplete');
        }

        /** @var array<string, mixed> $stored */
        $stored = $payload['stored'];
        /** @var array<string, mixed> $config */
        $config = $payload['config'];

        if ($recipients !== null) {
            $config['recipient'] = ['type' => 'custom', 'data' => $this->toRecipientMap($recipients)];
        }

        try {
            $context = $this->contextFactory->create(
                $stored,
                \is_string($payload['languageId'] ?? null) ? $payload['languageId'] : null,
                \is_string($payload['currencyId'] ?? null) ? $payload['currencyId'] : null,
            );

            $eventName = \is_string($payload['eventName']) ? $payload['eventName'] : '';
            $flow = $this->flowFactory->restore($eventName, $context, $stored);
            $flow->setConfig($config);

            $state = new FlowState();
            $state->flowId = \is_string($payload['flowId'] ?? null) ? $payload['flowId'] : '';
            $flow->setFlowState($state);
        } catch (MailArchiveException $e) {
            throw $e;
        } catch (\Throwable $e) {
            $this->logger->warning('Mail archive could not restore the flow of a failed mail: ' . $e->getMessage(), ['exception' => $e]);

            throw MailArchiveException::rerenderUnavailable($e->getMessage());
        }

        $this->recording = true;
        $this->sent = false;
        $this->error = null;
        $onMailSent = $this->onMailSent(...);
        $onMailError = $this->onMailError(...);
        $this->eventDispatcher->addListener(MailSentEvent::class, $onMailSent);
        $this->eventDispatcher->addListener(MailErrorEvent::class, $onMailError);

        try {
            $this->sendMailAction->handleFlow($flow);
        } catch (\Throwable $e) {
            $this->error ??= $e->getMessage();
        } finally {
            $this->recording = false;
            $this->eventDispatcher->removeListener(MailSentEvent::class, $onMailSent);
            $this->eventDispatcher->removeListener(MailErrorEvent::class, $onMailError);
        }

        if ($this->wasSent()) {
            return;
        }

        $error = $this->getRecordedError();
        if ($error !== null) {
            throw MailArchiveException::rerenderFailed($error);
        }

        throw MailArchiveException::rerenderNotSent();
    }

    /**
     * Read through methods: the flags are set by the event listeners while handleFlow() runs.
     */
    private function wasSent(): bool
    {
        return $this->sent;
    }

    private function getRecordedError(): ?string
    {
        return $this->error;
    }

    /**
     * @param list<Address> $recipients
     *
     * @return array<string, string>
     */
    private function toRecipientMap(array $recipients): array
    {
        $map = [];
        foreach ($recipients as $recipient) {
            $map[$recipient->getAddress()] = $recipient->getName();
        }

        return $map;
    }
}
