<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Subscriber;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\LockWaitTimeoutException;
use Frosh\MailArchive\Content\MailArchive\MailArchiveDefinition;
use Frosh\MailArchive\Content\MailArchive\MailArchiveEntity;
use Frosh\MailArchive\Services\EmlFileManager;
use Frosh\MailArchive\Services\MailSender;
use Psr\Log\LoggerInterface;
use Shopware\Core\Framework\Api\Context\SystemSource;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\DataAbstractionLayer\EntityCollection;
use Shopware\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopware\Core\Framework\Uuid\Uuid;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\Mailer\Event\FailedMessageEvent;
use Symfony\Component\Mailer\Event\SentMessageEvent;
use Symfony\Component\Mime\Email;
use Symfony\Component\Mime\Part\DataPart;
use Symfony\Component\Mime\RawMessage;

readonly class MailTransportSubscriber implements EventSubscriberInterface
{
    /**
     * @param EntityRepository<EntityCollection<MailArchiveEntity>> $froshMailArchiveRepository
     */
    public function __construct(
        private EntityRepository $froshMailArchiveRepository,
        private EmlFileManager $emlFileManager,
        private Connection $connection,
        private LoggerInterface $logger,
    ) {
    }

    public static function getSubscribedEvents(): array
    {
        return [
            FailedMessageEvent::class => 'onMessageFailed',
            SentMessageEvent::class => 'onMessageSent',
        ];
    }

    public function onMessageFailed(FailedMessageEvent $e): void
    {
        $message = $e->getMessage();
        $this->updateArchiveState($message, MailSender::TRANSPORT_STATE_FAILED);
    }

    public function onMessageSent(SentMessageEvent $event): void
    {
        $message = $event->getMessage()->getOriginalMessage();
        $this->updateArchiveState($message, MailSender::TRANSPORT_STATE_SENT);
    }

    private function updateArchiveState(RawMessage $message, string $newState): void
    {
        if (!$message instanceof Email) {
            return;
        }

        try {
            $context = new Context(new SystemSource());
            $archiveId = $this->getArchiveIdByMessage($message);

            if (!$archiveId || !$this->isArchiveVisible($archiveId, $newState)) {
                return;
            }

            $emlPath = $this->emlFileManager->writeFile($archiveId, $message->toString());

            $attachments = $this->getAttachments($message, $archiveId);
            $this->froshMailArchiveRepository->update([[
                'id' => $archiveId,
                'transportState' => $newState,
                'attachments' => $attachments,
                'emlPath' => $emlPath,
            ]], $context);
        } catch (\Throwable $exception) {
            $this->logger->error('Could not update mail archive transport state {transportState}.', [
                'archiveId' => $archiveId ?? null,
                'transportState' => $newState,
                'exception' => $exception,
            ]);
        }
    }

    /**
     * The archive entry is written in the transaction that sends the mail. A queued mail can reach the transport
     * before that transaction commits or after it rolled back; updating the entry then fails after the mail was
     * sent, and the message queue retries and sends it again.
     */
    private function isArchiveVisible(string $archiveId, string $newState): bool
    {
        $logContext = ['archiveId' => $archiveId, 'transportState' => $newState];
        $sql = 'SELECT 1 FROM `' . MailArchiveDefinition::ENTITY_NAME . '` WHERE `id` = :id';
        $params = ['id' => Uuid::fromHexToBytes($archiveId)];
        $inTransaction = $this->connection->isTransactionActive();

        try {
            if ($inTransaction) {
                // A locking read can see a newer row than the DAL's snapshot. A plain read
                // uses the same snapshot as the DAL and still sees a synchronous send's own insert.
                $exists = $this->connection->fetchOne($sql, $params) !== false;
            } else {
                // Wait for the sending transaction before the DAL starts its own transaction.
                $exists = $this->connection->transactional(
                    static fn (Connection $connection): bool => $connection->fetchOne($sql . ' FOR UPDATE', $params) !== false,
                );
            }
        } catch (LockWaitTimeoutException $exception) {
            $this->logger->warning(
                'Mail archive {archiveId} stayed locked by the sending transaction, transport state "{transportState}" is not stored.',
                $logContext + ['exception' => $exception],
            );

            return false;
        }

        if (!$exists) {
            $this->logger->warning(
                $inTransaction
                    ? 'Mail archive {archiveId} is not visible in the current transaction. Transport state "{transportState}" is not stored.'
                    : 'Mail archive {archiveId} does not exist, the sending transaction was rolled back. Transport state "{transportState}" is not stored.',
                $logContext,
            );
        }

        return $exists;
    }

    /**
     * @return array<array{'id': string, 'fileName': string, 'contentType': string, 'fileSize': int}>
     */
    private function getAttachments(Email $message, string $archiveId): array
    {
        $attachments = $message->getAttachments();

        // Deterministic IDs make repeated transport events update the same
        // attachment records instead of inserting duplicates.
        return array_map(static fn (DataPart $attachment, int $index) => [
            'id' => md5($archiveId . ':' . $index),
            'fileName' => $attachment->getFilename() ?? 'attachment',
            'contentType' => $attachment->getContentType(),
            'fileSize' => \strlen($attachment->getBody()),
        ], $attachments, array_keys($attachments));
    }

    private function getArchiveIdByMessage(Email $message): ?string
    {
        $messageId = $message->getHeaders()->get(MailSender::FROSH_MESSAGE_ID_HEADER)?->getBody();

        if (!\is_string($messageId)) {
            $messageId = $message->getHeaders()->get(MailSender::LEGACY_FROSH_MESSAGE_ID_HEADER)?->getBody();
        }

        if (\is_string($messageId)) {
            return $messageId;
        }

        return null;
    }
}
