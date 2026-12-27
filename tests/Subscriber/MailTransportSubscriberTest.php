<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Tests\Subscriber;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Driver\Exception as DriverException;
use Doctrine\DBAL\Exception\LockWaitTimeoutException;
use Frosh\MailArchive\Content\MailArchive\MailArchiveEntity;
use Frosh\MailArchive\Services\EmlFileManager;
use Frosh\MailArchive\Services\MailSender;
use Frosh\MailArchive\Subscriber\MailTransportSubscriber;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;
use Shopware\Core\Framework\DataAbstractionLayer\EntityCollection;
use Shopware\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopware\Core\Framework\Uuid\Uuid;
use Symfony\Component\Mailer\Envelope;
use Symfony\Component\Mailer\Event\FailedMessageEvent;
use Symfony\Component\Mailer\Event\SentMessageEvent;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mime\Address;
use Symfony\Component\Mime\Email;

/**
 * @internal
 */
#[CoversClass(MailTransportSubscriber::class)]
class MailTransportSubscriberTest extends TestCase
{
    private const ARCHIVE_ID = '01a2841a30e770aab880a4c6bd2a2cc2';

    /**
     * @var EntityRepository<EntityCollection<MailArchiveEntity>>&MockObject
     */
    private EntityRepository $repository;

    private EmlFileManager&MockObject $emlFileManager;

    private Connection&MockObject $connection;

    private LoggerInterface&MockObject $logger;

    protected function setUp(): void
    {
        $this->repository = $this->createMock(EntityRepository::class);
        $this->emlFileManager = $this->createMock(EmlFileManager::class);
        $this->connection = $this->createMock(Connection::class);
        $this->connection->method('transactional')->willReturnCallback(
            fn (\Closure $operation): mixed => $operation($this->connection),
        );
        $this->logger = $this->createMock(LoggerInterface::class);
    }

    #[DataProvider('transportStates')]
    public function testStoresTransportStateOfACommittedArchive(string $transportState): void
    {
        $this->connection->expects(static::once())->method('fetchOne')->with(
            static::stringEndsWith('FOR UPDATE'),
            ['id' => Uuid::fromHexToBytes(self::ARCHIVE_ID)],
        )->willReturn(1);

        $this->emlFileManager->expects(static::once())->method('writeFile')->willReturn('mails/recovered.eml.gz');
        $this->repository->expects(static::once())->method('update')->with(static::callback(
            static fn (array $payload): bool => \is_array($payload[0] ?? null)
                && ($payload[0]['id'] ?? null) === self::ARCHIVE_ID
                && ($payload[0]['transportState'] ?? null) === $transportState
                && ($payload[0]['emlPath'] ?? null) === 'mails/recovered.eml.gz',
        ));
        $this->logger->expects(static::never())->method('warning');

        $this->dispatch($transportState, $this->archivedEmail());
    }

    #[DataProvider('transportStates')]
    public function testSkipsArchiveOfARolledBackTransaction(string $transportState): void
    {
        $this->connection->method('fetchOne')->willReturn(false);

        $this->emlFileManager->expects(static::never())->method('writeFile');
        $this->repository->expects(static::never())->method('update');
        $this->logger->expects(static::once())->method('warning')->with(
            static::stringContains('rolled back'),
            ['archiveId' => self::ARCHIVE_ID, 'transportState' => $transportState],
        );

        $this->dispatch($transportState, $this->archivedEmail());
    }

    public function testSkipsArchiveThatStaysLocked(): void
    {
        $this->connection->method('fetchOne')->willThrowException(
            new LockWaitTimeoutException($this->createMock(DriverException::class), null),
        );

        $this->repository->expects(static::never())->method('update');
        $this->logger->expects(static::once())->method('warning')->with(
            static::stringContains('stayed locked'),
            static::arrayHasKey('exception'),
        );

        $this->dispatch(MailSender::TRANSPORT_STATE_SENT, $this->archivedEmail());
    }

    #[DataProvider('transportFailures')]
    public function testLogsArchiveFailuresWithoutThrowing(string $transportState, string $failure): void
    {
        $exception = new \RuntimeException('Archive unavailable');
        if ($failure === 'visibility') {
            $this->connection->method('fetchOne')->willThrowException($exception);
        } else {
            $this->connection->method('fetchOne')->willReturn(1);
        }

        if ($failure === 'write') {
            $this->emlFileManager->method('writeFile')->willThrowException($exception);
            $this->repository->expects(static::never())->method('update');
        } elseif ($failure === 'update') {
            $this->repository->method('update')->willThrowException($exception);
        }

        $this->logger->expects(static::once())->method('error')->with(
            static::stringContains('transport state'),
            static::callback(static fn (array $context): bool => $context['exception'] === $exception
                && $context['transportState'] === $transportState),
        );

        $this->dispatch($transportState, $this->archivedEmail());
    }

    public function testReadsLegacyArchiveHeader(): void
    {
        $email = $this->email();
        $email->getHeaders()->addTextHeader(MailSender::LEGACY_FROSH_MESSAGE_ID_HEADER, self::ARCHIVE_ID);
        $this->connection->expects(static::once())->method('fetchOne')->willReturn(1);

        $this->repository->expects(static::once())->method('update');

        $this->dispatch(MailSender::TRANSPORT_STATE_SENT, $email);
    }

    public function testIgnoresMailWithoutArchiveHeader(): void
    {
        $this->connection->expects(static::never())->method('transactional');
        $this->repository->expects(static::never())->method('update');

        $this->dispatch(MailSender::TRANSPORT_STATE_FAILED, $this->email());
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function transportStates(): iterable
    {
        yield 'sent' => [MailSender::TRANSPORT_STATE_SENT];
        yield 'failed' => [MailSender::TRANSPORT_STATE_FAILED];
    }

    /**
     * @return iterable<string, array{string, string}>
     */
    public static function transportFailures(): iterable
    {
        foreach (self::transportStates() as $name => [$state]) {
            foreach (['visibility', 'write', 'update'] as $failure) {
                yield $name . ' ' . $failure => [$state, $failure];
            }
        }
    }

    private function dispatch(string $transportState, Email $email): void
    {
        $subscriber = new MailTransportSubscriber($this->repository, $this->emlFileManager, $this->connection, $this->logger);

        if ($transportState === MailSender::TRANSPORT_STATE_SENT) {
            $envelope = new Envelope(new Address('shop@example.com'), [new Address('customer@example.com')]);
            $subscriber->onMessageSent(new SentMessageEvent(new SentMessage($email, $envelope)));

            return;
        }

        $subscriber->onMessageFailed(new FailedMessageEvent($email, new \RuntimeException('421 Try again later')));
    }

    private function archivedEmail(): Email
    {
        $email = $this->email();
        $email->getHeaders()->addTextHeader(MailSender::FROSH_MESSAGE_ID_HEADER, self::ARCHIVE_ID);

        return $email;
    }

    private function email(): Email
    {
        return (new Email())
            ->from('shop@example.com')
            ->to('customer@example.com')
            ->subject('Order confirmation')
            ->text('Thank you for your order.');
    }
}
