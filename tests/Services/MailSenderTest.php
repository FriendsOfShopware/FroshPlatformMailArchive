<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Tests\Services;

use Frosh\MailArchive\Services\EmlFileManager;
use Frosh\MailArchive\Services\MailSender;
use League\Flysystem\UnableToWriteFile;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;
use Shopware\Core\Content\Mail\Service\AbstractMailSender;
use Shopware\Core\Framework\DataAbstractionLayer\EntityRepository;
use Symfony\Component\HttpFoundation\RequestStack;
use Symfony\Component\Mime\Email;

/**
 * @internal
 */
#[CoversClass(MailSender::class)]
class MailSenderTest extends TestCase
{
    public function testFileFailureStillCreatesArchiveAndSendsMail(): void
    {
        $exception = UnableToWriteFile::atLocation('mails/archive.eml.gz', 'Filesystem unavailable');
        $files = $this->createMock(EmlFileManager::class);
        $files->method('writeFile')->willThrowException($exception);
        $repository = $this->createMock(EntityRepository::class);
        $repository->expects(static::once())->method('create')->with(static::callback(
            static fn (array $payload): bool => \array_key_exists('emlPath', $payload[0])
                && $payload[0]['emlPath'] === null
                && $payload[0]['transportState'] === MailSender::TRANSPORT_STATE_PENDING,
        ));
        $logger = $this->createMock(LoggerInterface::class);
        $logger->expects(static::once())->method('error')->with(
            static::stringContains('archive file'),
            static::callback(static fn (array $context): bool => $context['exception'] === $exception),
        );
        $decorated = $this->createMock(AbstractMailSender::class);
        $decorated->expects(static::once())->method('send');

        $sender = new MailSender($decorated, new RequestStack(), $repository, $this->createMock(EntityRepository::class), $files, $logger);
        $sender->send($this->email());
    }

    public function testSuccessfulFileWriteIsStored(): void
    {
        $files = $this->createMock(EmlFileManager::class);
        $files->method('writeFile')->willReturn('mails/archive.eml.gz');
        $repository = $this->createMock(EntityRepository::class);
        $repository->expects(static::once())->method('create')->with(static::callback(
            static fn (array $payload): bool => $payload[0]['emlPath'] === 'mails/archive.eml.gz',
        ));
        $decorated = $this->createMock(AbstractMailSender::class);
        $decorated->expects(static::once())->method('send');
        $logger = $this->createMock(LoggerInterface::class);
        $logger->expects(static::never())->method('error');

        $sender = new MailSender($decorated, new RequestStack(), $repository, $this->createMock(EntityRepository::class), $files, $logger);
        $sender->send($this->email());
    }

    public function testDatabaseFailureStillSendsMail(): void
    {
        $exception = new \RuntimeException('Database unavailable');
        $files = $this->createMock(EmlFileManager::class);
        $files->method('writeFile')->willReturn('mails/archive.eml.gz');
        $repository = $this->createMock(EntityRepository::class);
        $repository->method('create')->willThrowException($exception);
        $logger = $this->createMock(LoggerInterface::class);
        $logger->expects(static::once())->method('error')->with(
            static::stringContains('save mail archive'),
            static::callback(static fn (array $context): bool => $context['exception'] === $exception),
        );
        $decorated = $this->createMock(AbstractMailSender::class);
        $decorated->expects(static::once())->method('send');

        $sender = new MailSender($decorated, new RequestStack(), $repository, $this->createMock(EntityRepository::class), $files, $logger);
        $sender->send($this->email());
    }

    public function testMailDeliveryFailureStillPropagates(): void
    {
        $files = $this->createMock(EmlFileManager::class);
        $files->method('writeFile')->willReturn('mails/archive.eml.gz');
        $decorated = $this->createMock(AbstractMailSender::class);
        $decorated->method('send')->willThrowException(new \RuntimeException('Delivery failed'));
        $sender = new MailSender(
            $decorated,
            new RequestStack(),
            $this->createMock(EntityRepository::class),
            $this->createMock(EntityRepository::class),
            $files,
            $this->createMock(LoggerInterface::class),
        );

        $this->expectExceptionMessage('Delivery failed');
        $sender->send($this->email());
    }

    private function email(): Email
    {
        $email = (new Email())->from('shop@example.com')->to('customer@example.com')->subject('Order')->text('Thank you');
        $email->getHeaders()->addTextHeader(MailSender::FROSH_CUSTOMER_ID_HEADER, '01a2841a30e770aab880a4c6bd2a2cc2');

        return $email;
    }
}
