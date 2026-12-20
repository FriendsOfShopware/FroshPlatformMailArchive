<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Tests\Subscriber;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\DriverManager;
use Frosh\MailArchive\Services\EmlFileManager;
use Frosh\MailArchive\Services\MailSender;
use Frosh\MailArchive\Subscriber\MailTransportSubscriber;
use Frosh\MailArchive\Tests\ShopwareIntegration;
use PHPUnit\Framework\TestCase;
use Shopware\Core\Framework\Log\Package;
use Shopware\Core\Framework\Test\TestCaseBase\KernelTestBehaviour;
use Shopware\Core\Framework\Uuid\Uuid;
use Symfony\Component\EventDispatcher\EventDispatcher;
use Symfony\Component\Mailer\Transport\NullTransport;
use Symfony\Component\Mime\Email;
use Symfony\Component\Process\Process;

/**
 * @internal
 */
#[Package('framework')]
final class MailTransportSubscriberIntegrationTest extends TestCase
{
    use KernelTestBehaviour;

    private Connection $worker;
    private EmlFileManager $files;
    private string $archiveId;
    private string $emlPath;
    private ?Process $sender = null;
    private ?int $lockWaitTimeout = null;

    protected function setUp(): void
    {
        if (!ShopwareIntegration::bootIfAvailable()) {
            static::markTestSkipped('Shopware project with a test database is not available.');
        }

        $this->worker = static::getContainer()->get(Connection::class);
        $this->files = static::getContainer()->get(EmlFileManager::class);
        $this->archiveId = Uuid::randomHex();
        $this->emlPath = $this->files->writeFile($this->archiveId, 'before transport');
    }

    protected function tearDown(): void
    {
        if (!isset($this->emlPath)) {
            return;
        }

        $this->sender?->stop();
        if ($this->lockWaitTimeout !== null) {
            $this->worker->executeStatement('SET SESSION innodb_lock_wait_timeout = ' . $this->lockWaitTimeout);
        }

        if ($this->worker->isTransactionActive()) {
            $this->worker->rollBack();
        }

        $this->worker->delete('frosh_mail_archive', ['id' => Uuid::fromHexToBytes($this->archiveId)]);
        $this->files->deleteEmlFile($this->emlPath);
    }

    public function testWaitsForCommitBeforeUpdatingStateAndAttachments(): void
    {
        $sender = $this->startSender('commit');

        $this->sendMail();

        static::assertSame(0, $sender->wait(), $sender->getErrorOutput());
        static::assertSame('sent', $this->readState());
        static::assertSame('invoice.txt', $this->worker->fetchOne(
            'SELECT file_name FROM frosh_mail_archive_attachment WHERE mail_archive_id = ?',
            [Uuid::fromHexToBytes($this->archiveId)],
        ));
    }

    public function testWaitsForRollbackAndLeavesTheStoredMailUntouched(): void
    {
        $sender = $this->startSender('rollback');

        $this->sendMail();

        static::assertSame(0, $sender->wait(), $sender->getErrorOutput());
        static::assertFalse($this->readState());
        static::assertSame('before transport', $this->files->getEmlFileAsString($this->emlPath));
    }

    public function testLockTimeoutLeavesTheLateCommitPending(): void
    {
        $this->lockWaitTimeout = (int) $this->worker->fetchOne('SELECT @@SESSION.innodb_lock_wait_timeout');
        $this->worker->executeStatement('SET SESSION innodb_lock_wait_timeout = 1');
        $sender = DriverManager::getConnection($this->worker->getParams());
        $sender->beginTransaction();
        $sender->insert('frosh_mail_archive', $this->createArchiveRow());

        $this->sendMail();
        $sender->commit();

        static::assertFalse($this->worker->isTransactionActive());
        static::assertSame('pending', $this->readState());
        static::assertSame('before transport', $this->files->getEmlFileAsString($this->emlPath));
    }

    public function testSkipsAnArchiveOutsideTheWorkerSnapshot(): void
    {
        $this->worker->executeStatement('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $this->worker->beginTransaction();
        static::assertFalse($this->readState());
        $sender = DriverManager::getConnection($this->worker->getParams());
        $sender->insert('frosh_mail_archive', $this->createArchiveRow());

        $this->sendMail();

        static::assertSame('before transport', $this->files->getEmlFileAsString($this->emlPath));
        $this->worker->commit();
        static::assertSame('pending', $this->readState());
    }

    public function testSynchronousDeliverySeesItsOwnUncommittedArchive(): void
    {
        $this->worker->beginTransaction();
        $this->worker->insert('frosh_mail_archive', $this->createArchiveRow());

        $this->sendMail();

        static::assertSame('sent', $this->readState());
        $this->worker->rollBack();
        static::assertFalse($this->readState());
    }

    private function startSender(string $outcome): Process
    {
        $this->sender = new Process([
            \PHP_BINARY,
            __DIR__ . '/fixtures/insert-archive.php',
            (string) $this->worker->fetchOne('SELECT CONNECTION_ID()'),
            $outcome,
        ], env: ['DATABASE_URL' => $_SERVER['DATABASE_URL']]);
        $this->sender->setInput(json_encode($this->createArchiveRow(binaryId: false), \JSON_THROW_ON_ERROR));
        $this->sender->start();
        $ready = $this->sender->waitUntil(
            static fn (string $type, string $output): bool => $type === Process::OUT && str_contains($output, 'inserted'),
        );
        static::assertTrue($ready, $this->sender->getErrorOutput());

        return $this->sender;
    }

    /**
     * @return array<string, string>
     */
    private function createArchiveRow(bool $binaryId = true): array
    {
        return [
            'id' => $binaryId ? Uuid::fromHexToBytes($this->archiveId) : $this->archiveId,
            'eml_path' => $this->emlPath,
            'sender' => '{"shop@example.com":"Shop"}',
            'receiver' => '{"customer@example.com":"Customer"}',
            'subject' => 'Order confirmation',
            'transport_state' => 'pending',
            'created_at' => '2026-01-01 00:00:00',
        ];
    }

    private function readState(): string|false
    {
        return $this->worker->fetchOne('SELECT transport_state FROM frosh_mail_archive WHERE id = ?', [Uuid::fromHexToBytes($this->archiveId)]);
    }

    private function sendMail(): void
    {
        $dispatcher = new EventDispatcher();
        $dispatcher->addSubscriber(static::getContainer()->get(MailTransportSubscriber::class));

        $mail = (new Email())
            ->from('shop@example.com')
            ->to('customer@example.com')
            ->subject('Order confirmation')
            ->text('Thank you.')
            ->attach('Invoice', 'invoice.txt', 'text/plain');
        $mail->getHeaders()->addTextHeader(MailSender::FROSH_MESSAGE_ID_HEADER, $this->archiveId);
        (new NullTransport($dispatcher))->send($mail);
    }
}
