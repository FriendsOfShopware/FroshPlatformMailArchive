<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Tests\Subscriber;

use Frosh\MailArchive\Services\EmlFileManager;
use Frosh\MailArchive\Services\MailSender;
use Frosh\MailArchive\Subscriber\MailTransportSubscriber;
use League\Flysystem\Filesystem;
use League\Flysystem\InMemory\InMemoryFilesystemAdapter;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopware\Core\Framework\DataAbstractionLayer\Event\EntityWrittenContainerEvent;
use Shopware\Core\Framework\Event\NestedEventCollection;
use Symfony\Component\Mailer\Envelope;
use Symfony\Component\Mailer\Event\FailedMessageEvent;
use Symfony\Component\Mailer\Event\SentMessageEvent;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mailer\Exception\TransportException;
use Symfony\Component\Mime\Address;
use Symfony\Component\Mime\Email;

/**
 * @internal
 */
#[CoversClass(MailTransportSubscriber::class)]
class MailTransportSubscriberTest extends TestCase
{
    private const ARCHIVE_ID = '018f8dd0865b7f37a99b37e811b91a0a';

    public function testTransportErrorIsStoredWithTheFailedState(): void
    {
        $update = $this->update(static function (MailTransportSubscriber $subscriber, Email $mail): void {
            $subscriber->onMessageFailed(new FailedMessageEvent($mail, new TransportException('Expected response code "250" but got "550"')));
        });

        static::assertSame(MailSender::TRANSPORT_STATE_FAILED, $update['transportState']);
        static::assertSame('Expected response code "250" but got "550"', $update['errorMessage']);
    }

    public function testSentMailKeepsAnEarlierError(): void
    {
        $update = $this->update(static function (MailTransportSubscriber $subscriber, Email $mail): void {
            $envelope = new Envelope(new Address('shop@example.com'), [new Address('customer@example.com')]);
            $subscriber->onMessageSent(new SentMessageEvent(new SentMessage($mail, $envelope)));
        });

        static::assertSame(MailSender::TRANSPORT_STATE_SENT, $update['transportState']);
        static::assertArrayNotHasKey('errorMessage', $update);
    }

    /**
     * @return array<string, mixed>
     */
    private function update(\Closure $dispatch): array
    {
        $payload = null;
        $repository = $this->createMock(EntityRepository::class);
        $repository->expects($this->once())->method('update')->willReturnCallback(function (array $data) use (&$payload) {
            $payload = $data[0];

            return new EntityWrittenContainerEvent(Context::createDefaultContext(), new NestedEventCollection(), []);
        });

        $mail = (new Email())->from('shop@example.com')->to('customer@example.com')->subject('Subject')->text('Content');
        $mail->getHeaders()->addTextHeader(MailSender::FROSH_MESSAGE_ID_HEADER, self::ARCHIVE_ID);

        $dispatch(new MailTransportSubscriber($repository, new EmlFileManager(new Filesystem(new InMemoryFilesystemAdapter()))), $mail);

        static::assertIsArray($payload);
        static::assertSame(self::ARCHIVE_ID, $payload['id']);

        return $payload;
    }
}
