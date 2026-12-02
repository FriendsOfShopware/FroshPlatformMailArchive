<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Controller\Api;

use Frosh\MailArchive\Acl\MailArchivePrivileges;
use Frosh\MailArchive\Content\MailArchive\MailArchiveAttachmentEntity;
use Frosh\MailArchive\Content\MailArchive\MailArchiveEntity;
use Frosh\MailArchive\Content\MailArchive\MailArchiveException;
use Frosh\MailArchive\Services\EmlFileManager;
use Frosh\MailArchive\Services\FlowMailReplayerInterface;
use Frosh\MailArchive\Services\MailSender;
use Frosh\MailArchive\Services\PreviewImageSourceProvider;
use Frosh\MailArchive\Services\ResendRecipientOverride;
use Shopware\Core\Content\Mail\Service\AbstractMailSender;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\DataAbstractionLayer\EntityCollection;
use Shopware\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopware\Core\Framework\Routing\ApiRouteScope;
use Shopware\Core\Framework\Uuid\Uuid;
use Shopware\Core\PlatformRequest;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\RequestStack;
use Symfony\Component\Mime\Address;
use Symfony\Component\Mime\Email;
use Symfony\Component\Mime\Exception\ExceptionInterface;
use Symfony\Component\Routing\Attribute\Route;
use ZBateson\MailMimeParser\Header\AddressHeader;
use ZBateson\MailMimeParser\Header\DateHeader;
use ZBateson\MailMimeParser\Header\IHeader;
use ZBateson\MailMimeParser\Header\Part\AddressPart;

#[Route(defaults: [PlatformRequest::ATTRIBUTE_ROUTE_SCOPE => [ApiRouteScope::ID]])]
class MailArchiveController extends AbstractController
{
    /**
     * @param EntityRepository<EntityCollection<MailArchiveEntity>> $froshMailArchiveRepository
     * @param EntityRepository<EntityCollection<MailArchiveAttachmentEntity>> $froshMailArchiveAttachmentRepository
     */
    public function __construct(
        private readonly EntityRepository $froshMailArchiveRepository,
        private readonly EntityRepository $froshMailArchiveAttachmentRepository,
        #[Autowire(service: MailSender::class)]
        private readonly AbstractMailSender $mailSender,
        private readonly RequestStack $requestStack,
        private readonly EmlFileManager $emlFileManager,
        private readonly ResendRecipientOverride $resendRecipientOverride,
        private readonly PreviewImageSourceProvider $previewImageSourceProvider,
        private readonly FlowMailReplayerInterface $flowMailReplayer,
    ) {
    }

    #[Route(
        path: '/api/_action/frosh-mail-archive/preview-image-sources',
        name: 'api.action.frosh-mail-archive.preview-image-sources',
        defaults: [PlatformRequest::ATTRIBUTE_ACL => [MailArchivePrivileges::READ]],
        methods: [Request::METHOD_GET],
    )]
    public function previewImageSources(Context $context): JsonResponse
    {
        return new JsonResponse([
            'sources' => $this->previewImageSourceProvider->getSources($context),
        ]);
    }

    #[Route(
        path: '/api/_action/frosh-mail-archive/fetch-eml-headers',
        name: 'api.action.frosh-mail-archive.fetch-eml-headers',
        defaults: [PlatformRequest::ATTRIBUTE_ACL => [MailArchivePrivileges::READ]],
        methods: [Request::METHOD_POST],
    )]
    public function fetchEmlHeaders(Request $request, Context $context): JsonResponse
    {
        $mailId = $request->request->get('mailId');

        if (!\is_string($mailId)) {
            throw MailArchiveException::parameterMissing('mailId');
        }

        $mailArchive = $this->froshMailArchiveRepository->search(new Criteria([$mailId]), $context)->getEntities()->first();
        if (!$mailArchive instanceof MailArchiveEntity) {
            throw MailArchiveException::notFound();
        }

        $emlPath = $mailArchive->getEmlPath();
        if ($emlPath === null) {
            return new JsonResponse([]);
        }

        $emlMessage = $this->emlFileManager->getEmlAsMessage($emlPath);
        if ($emlMessage === false) {
            return new JsonResponse([]);
        }

        $headers = [];
        foreach ($emlMessage->getAllHeaders() as $header) {
            // getValue() of an address header is its first address only: To, Cc and Bcc list all of them.
            $headers[$header->getName()] = $header instanceof AddressHeader ? $this->formatAddressHeader($header) : $header->getValue();
        }

        return new JsonResponse($headers);
    }

    #[Route(
        path: '/api/_action/frosh-mail-archive/resend-mail',
        name: 'api.action.frosh-mail-archive.resend-mail',
        defaults: [PlatformRequest::ATTRIBUTE_ACL => [MailArchivePrivileges::READ, MailArchivePrivileges::RESEND]],
        methods: [Request::METHOD_POST],
    )]
    public function resend(Request $request, Context $context): JsonResponse
    {
        $mailId = $request->request->get('mailId');

        if (!\is_string($mailId)) {
            throw MailArchiveException::parameterMissing('mailId');
        }

        $mailArchive = $this->froshMailArchiveRepository->search(new Criteria([$mailId]), $context)->getEntities()->first();
        if (!$mailArchive instanceof MailArchiveEntity) {
            throw MailArchiveException::notFound();
        }

        $mainRequest = $this->requestStack->getMainRequest();
        if (!$mainRequest instanceof Request) {
            throw new \RuntimeException('Cannot get mainRequest');
        }

        $mainRequest->attributes->set(PlatformRequest::ATTRIBUTE_SALES_CHANNEL_ID, $mailArchive->getSalesChannelId());

        $receiver = $request->request->all()['receiver'] ?? null;
        $receiverAddresses = $receiver !== null ? $this->createReceiverAddresses($receiver) : null;

        $emlPath = $mailArchive->getEmlPath();
        $isEml = $emlPath !== '' && $emlPath !== '0' && \is_string($emlPath);

        if (!$isEml) {
            // A mail that failed before it was sent has no EML and no body. A flow mail is rendered again;
            // the new mail lands in the same send history because this route carries the mailId (SourceMailResolver).
            $flowReplay = $mailArchive->getFlowReplay();
            if (\is_array($flowReplay) && $flowReplay !== []) {
                $this->flowMailReplayer->replay($flowReplay, $receiverAddresses);
                $this->markResent($mailId, $context);

                return new JsonResponse([
                    'success' => true,
                    'rerendered' => true,
                ]);
            }

            if (!$this->hasStoredContent($mailArchive)) {
                throw MailArchiveException::notResendable();
            }
        }

        $email = new Email();

        if ($isEml) {
            $this->enrichFromEml($emlPath, $email);
        } else {
            $this->enrichFromDatabase($mailArchive, $email);
        }

        $this->addLinkedRecordHeaders($mailArchive, $email);

        if ($receiverAddresses !== null) {
            $this->resendRecipientOverride->replace($email, $receiverAddresses);
        }

        $this->mailSender->send($email);

        $this->markResent($mailId, $context);

        return new JsonResponse([
            'success' => true,
        ]);
    }

    #[Route(
        path: '/api/_action/frosh-mail-archive/content',
        name: 'api.action.frosh-mail-archive.content',
        defaults: [PlatformRequest::ATTRIBUTE_ACL => [MailArchivePrivileges::READ]],
        methods: [Request::METHOD_POST],
    )]
    public function download(Request $request, Context $context): JsonResponse
    {
        $mailId = $request->request->get('mailId');

        if (!\is_string($mailId)) {
            throw MailArchiveException::parameterMissing('mailId');
        }

        $mailArchive = $this->froshMailArchiveRepository->search(new Criteria([$mailId]), $context)->getEntities()->first();
        if (!$mailArchive instanceof MailArchiveEntity) {
            throw MailArchiveException::notFound();
        }

        $content = $this->getContent($mailArchive->getEmlPath());

        if ($content === false || $content === '') {
            throw new \RuntimeException('Cannot read eml file or file is empty');
        }

        $fileNameParts = [];

        if ($mailArchive->getCreatedAt() instanceof \DateTimeInterface) {
            $fileNameParts[] = $mailArchive->getCreatedAt()->format('Y-m-d_H-i-s');
        }

        $fileNameParts[] = $mailArchive->getSubject();

        $fileName = $this->getFileName($fileNameParts) . '.eml';

        return new JsonResponse([
            'success' => true,
            'content' => $content,
            'fileName' => $fileName,
        ]);
    }

    #[Route(
        path: '/api/_action/frosh-mail-archive/attachment',
        name: 'api.action.frosh-mail-archive.attachment',
        defaults: [PlatformRequest::ATTRIBUTE_ACL => [MailArchivePrivileges::READ, MailArchivePrivileges::ATTACHMENT_READ]],
        methods: [Request::METHOD_POST],
    )]
    public function attachment(Request $request, Context $context): JsonResponse
    {
        $attachmentId = $request->request->getString('attachmentId');
        if (!Uuid::isValid($attachmentId)) {
            throw MailArchiveException::parameterInvalidUuid('attachmentId');
        }

        $criteria = new Criteria([$attachmentId]);
        $criteria->addAssociation('mailArchive');

        $attachment = $this->froshMailArchiveAttachmentRepository->search($criteria, $context)->getEntities()->first();
        if (!$attachment instanceof MailArchiveAttachmentEntity) {
            throw MailArchiveException::notFound();
        }

        $mailArchive = $attachment->getMailArchive();
        if (!$mailArchive instanceof MailArchiveEntity) {
            throw MailArchiveException::notFound();
        }

        $emlPath = $mailArchive->getEmlPath();
        $isEml = $emlPath !== '' && $emlPath !== '0' && \is_string($emlPath);

        if (!$isEml) {
            throw new \RuntimeException('Cannot read eml file or file is empty');
        }

        $message = $this->emlFileManager->getEmlAsMessage($emlPath);

        if ($message === false) {
            throw new \RuntimeException('Cannot read eml file or file is empty');
        }

        $content = null;

        foreach ($message->getAllAttachmentParts() as $part) {
            if ($part->getFilename() === $attachment->getFileName()) {
                $content = $part->getContent();

                break;
            }
        }

        if ($content === null || $content === '') {
            throw new \RuntimeException('Cannot find attachment in eml file');
        }

        $fileNameParts = [];

        if ($mailArchive->getCreatedAt() instanceof \DateTimeInterface) {
            $fileNameParts[] = $mailArchive->getCreatedAt()->format('Y-m-d_H-i-s');
        }

        $fileNameParts[] = $mailArchive->getSubject();
        $fileNameParts[] = $attachment->getFileName();

        $fileName = $this->getFileName($fileNameParts);

        return new JsonResponse([
            'success' => true,
            'content' => \base64_encode($content),
            'contentType' => $attachment->getContentType(),
            'fileName' => $fileName,
        ]);
    }

    private function formatAddressHeader(AddressHeader $header): string
    {
        return implode(', ', array_map(
            static fn (AddressPart $part): string => $part->getName() !== '' ? \sprintf('%s <%s>', $part->getName(), $part->getEmail()) : (string) $part->getEmail(),
            $header->getAddresses(),
        ));
    }

    private function markResent(string $mailId, Context $context): void
    {
        $context->scope(Context::SYSTEM_SCOPE, function (Context $systemContext) use ($mailId): void {
            $this->froshMailArchiveRepository->update([[
                'id' => $mailId,
                'transportState' => MailSender::TRANSPORT_STATE_RESENT,
            ]], $systemContext);
        });
    }

    /**
     * Mails archived before the EML file existed are resent from the stored body.
     */
    private function hasStoredContent(MailArchiveEntity $mailArchive): bool
    {
        return trim((string) $mailArchive->getHtmlText()) !== '' || trim((string) $mailArchive->getPlainText()) !== '';
    }

    /**
     * The archive removes these headers before it stores the EML, so a resend would otherwise lose the
     * links to customer, order, flow, template and sales channel. MailSender reads and removes them again.
     */
    private function addLinkedRecordHeaders(MailArchiveEntity $mailArchive, Email $email): void
    {
        $headers = [
            MailSender::FROSH_CUSTOMER_ID_HEADER => $mailArchive->getCustomerId(),
            MailSender::FROSH_ORDER_ID_HEADER => $mailArchive->getOrderId(),
            MailSender::FROSH_FLOW_ID_HEADER => $mailArchive->getFlowId(),
            MailSender::FROSH_MAIL_TEMPLATE_ID_HEADER => $mailArchive->getMailTemplateId(),
            MailSender::FROSH_SALES_CHANNEL_ID_HEADER => $mailArchive->getSalesChannelId(),
        ];

        foreach ($headers as $name => $value) {
            $email->getHeaders()->remove($name);

            if ($value !== null && $value !== '') {
                $email->getHeaders()->addTextHeader($name, $value);
            }
        }
    }

    private function enrichFromEml(string $emlPath, Email $email): void
    {
        $message = $this->emlFileManager->getEmlAsMessage($emlPath);

        if ($message === false) {
            throw new \RuntimeException('Cannot read eml file');
        }

        $email->html($message->getHtmlContent());
        $email->text($message->getTextContent());

        foreach ($message->getAllHeaders() as $header) {
            $headerValue = $this->getHeaderValue($header);

            // skip multipart/ headers due to multiple content types breaking the resent email
            if ($header->getName() === 'Content-Type' && \in_array($headerValue, ['multipart/alternative', 'multipart/mixed'], true)) {
                continue;
            }

            if ($header->getName() === 'Return-Path') {
                $headerValue = $this->determineReturnPath($headerValue);

                if ($headerValue === null) {
                    continue;
                }
            }

            $email->getHeaders()->addHeader($header->getName(), $headerValue);
        }

        foreach ($message->getAllAttachmentParts() as $attachment) {
            if ($attachment->getContent() === null) {
                continue;
            }

            $email->attach($attachment->getContent(), $attachment->getFilename(), $attachment->getContentType());
        }
    }

    private function enrichFromDatabase(MailArchiveEntity $mailArchive, Email $email): void
    {
        foreach ($mailArchive->getReceiver() as $mail => $name) {
            $email->addTo(new Address($mail, $name));
        }

        foreach ($mailArchive->getSender() as $mail => $name) {
            $email->from(new Address($mail, $name));
        }

        $email->subject($mailArchive->getSubject());

        $email->html($mailArchive->getHtmlText());
        $email->text($mailArchive->getPlainText());
    }

    /**
     * @return non-empty-list<Address>
     */
    private function createReceiverAddresses(mixed $receiver): array
    {
        if (!\is_array($receiver) || $receiver === []) {
            throw MailArchiveException::parameterInvalidReceiver();
        }

        $addresses = [];

        foreach ($receiver as $entry) {
            if (!\is_string($entry) || \trim($entry) === '') {
                throw MailArchiveException::parameterInvalidReceiver();
            }

            try {
                $addresses[] = Address::create(\trim($entry));
            } catch (ExceptionInterface) {
                throw MailArchiveException::parameterInvalidReceiver();
            }
        }

        return $addresses;
    }

    /**
     * @return string|array<string|Address>|\DateTimeImmutable|null
     */
    private function getHeaderValue(IHeader $header): string|array|\DateTimeImmutable|null
    {
        if ($header instanceof AddressHeader) {
            /** @var AddressPart[] $addressParts */
            $addressParts = $header->getParts();

            return \array_map(function (AddressPart $part) use ($header) {
                if ($header->getName() === 'Return-Path') {
                    return $part->getEmail();
                }

                return new Address($part->getEmail(), $part->getName());
            }, $addressParts);
        }

        if ($header instanceof DateHeader) {
            return $header->getDateTimeImmutable();
        }

        return $header->getValue();
    }

    /**
     * @param array<string> $fileNameParts
     */
    private function getFileName(array $fileNameParts): string
    {
        return (string) preg_replace(
            '/[\x00-\x1F\x7F-\xFF]/',
            '',
            \implode(' ', $fileNameParts),
        );
    }

    private function getContent(?string $emlPath): false|string
    {
        if ($emlPath === '' || $emlPath === '0' || !\is_string($emlPath)) {
            return false;
        }

        return $this->emlFileManager->getEmlFileAsString($emlPath);
    }

    /**
     * @param \DateTimeImmutable|array<string|Address>|string|null $headerValue
     */
    private function determineReturnPath(\DateTimeImmutable|array|string|null $headerValue): ?string
    {
        // Extract first item for return-path since Symfony/Mailer needs to be a string value here
        if (\is_array($headerValue)) {
            $headerValue = array_pop($headerValue);
        }

        // extract mail from: <"mail@example.com" <mail@example.com>>
        // see https://github.com/symfony/symfony/pull/59796
        if ($headerValue instanceof Address) {
            return $headerValue->getEncodedAddress();
        }

        if (\is_string($headerValue)) {
            $regex = '/[<"]([^<>"\s]+@[^<>"\s]+)[>"]/';
            preg_match($regex, $headerValue, $matches);
            if (isset($matches[1])) {
                $headerValue = $matches[1];
            }
        }

        if (\is_string($headerValue)) {
            try {
                return (new Address($headerValue))->getEncodedAddress();
            } catch (\Throwable) {
                // we don't care about invalid addresses
            }
        }

        return null;
    }
}
