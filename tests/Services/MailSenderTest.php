<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Tests\Services;

use Frosh\MailArchive\Services\EmlFileManager;
use Doctrine\DBAL\Connection;
use Frosh\MailArchive\Services\MailSender;
use Frosh\MailArchive\Services\MailTriggerResolver;
use League\Flysystem\Filesystem;
use League\Flysystem\InMemory\InMemoryFilesystemAdapter;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopware\Core\Content\Mail\Service\AbstractMailSender;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopware\Core\Framework\DataAbstractionLayer\Event\EntityWrittenContainerEvent;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopware\Core\Framework\DataAbstractionLayer\Search\IdSearchResult;
use Shopware\Core\Framework\Event\NestedEventCollection;
use Shopware\Core\PlatformRequest;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\RequestStack;
use Symfony\Component\Mime\Address;
use Symfony\Component\Mime\Email;

/**
 * @internal
 */
#[CoversClass(MailSender::class)]
class MailSenderTest extends TestCase
{
    public function testCcAndBccAreArchived(): void
    {
        $email = (new Email())
            ->from('sender@example.com')
            ->to('receiver@example.com')
            ->cc(new Address('copy@example.com', 'Copy Person'), 'copy2@example.com')
            ->bcc(new Address('blind@example.com', 'Blind Person'))
            ->subject('Archived mail')
            ->text('Content');

        $payload = $this->send($email);

        static::assertSame(['copy@example.com' => 'Copy Person', 'copy2@example.com' => ''], $payload['cc']);
        static::assertSame(['blind@example.com' => 'Blind Person'], $payload['bcc']);
        static::assertSame(['receiver@example.com' => ''], $payload['receiver']);
    }

    public function testMailWithoutCcAndBccStoresEmptyLists(): void
    {
        $email = (new Email())
            ->from('sender@example.com')
            ->to('receiver@example.com')
            ->subject('Archived mail')
            ->text('Content');

        $payload = $this->send($email);

        static::assertSame([], $payload['cc']);
        static::assertSame([], $payload['bcc']);
    }

    public function testSalesChannelFromMailDataWinsOverTheRequest(): void
    {
        $email = $this->plainMail();
        $email->getHeaders()->addTextHeader(MailSender::FROSH_SALES_CHANNEL_ID_HEADER, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');

        $requestStack = new RequestStack();
        $request = new Request();
        $request->attributes->set(PlatformRequest::ATTRIBUTE_SALES_CHANNEL_ID, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
        $requestStack->push($request);

        $payload = $this->send($email, $requestStack);

        static::assertSame('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', $payload['salesChannelId']);
        static::assertFalse($email->getHeaders()->has(MailSender::FROSH_SALES_CHANNEL_ID_HEADER));
    }

    public function testSalesChannelFallsBackToTheRequest(): void
    {
        $email = $this->plainMail();
        $email->getHeaders()->addTextHeader(MailSender::FROSH_SALES_CHANNEL_ID_HEADER, '');

        $requestStack = new RequestStack();
        $request = new Request();
        $request->attributes->set(PlatformRequest::ATTRIBUTE_SALES_CHANNEL_ID, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
        $requestStack->push($request);

        static::assertSame('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', $this->send($email, $requestStack)['salesChannelId']);
    }

    public function testMailWithoutAnySalesChannelStoresNull(): void
    {
        static::assertNull($this->send($this->plainMail())['salesChannelId']);
    }

    public function testTriggerIsArchived(): void
    {
        $resolver = $this->createStub(MailTriggerResolver::class);
        $resolver->method('resolve')->willReturn(['type' => 'admin', 'detail' => null, 'userId' => 'cccccccccccccccccccccccccccccccc']);

        $payload = $this->send($this->plainMail(), null, $resolver);

        static::assertSame('admin', $payload['triggerType']);
        static::assertNull($payload['triggerDetail']);
        static::assertSame('cccccccccccccccccccccccccccccccc', $payload['triggerUserId']);
    }

    private function plainMail(): Email
    {
        return (new Email())->from('sender@example.com')->to('receiver@example.com')->subject('Archived mail')->text('Content');
    }

    /**
     * @return array<string, mixed>
     */
    private function send(Email $email, ?RequestStack $requestStack = null, ?MailTriggerResolver $resolver = null): array
    {
        $payload = null;

        $archiveRepository = $this->createMock(EntityRepository::class);
        $archiveRepository->expects($this->once())->method('create')
            ->willReturnCallback(function (array $data) use (&$payload) {
                $payload = $data[0];

                return new EntityWrittenContainerEvent(Context::createDefaultContext(), new NestedEventCollection(), []);
            });

        $customerRepository = $this->createStub(EntityRepository::class);
        $customerRepository->method('searchIds')->willReturn(new IdSearchResult(0, [], new Criteria(), Context::createDefaultContext()));

        $decorated = $this->createMock(AbstractMailSender::class);
        $decorated->expects($this->once())->method('send');

        $sender = new MailSender(
            $decorated,
            $requestStack ?? new RequestStack(),
            $archiveRepository,
            $customerRepository,
            new EmlFileManager(new Filesystem(new InMemoryFilesystemAdapter())),
            $resolver ?? new MailTriggerResolver($this->createStub(Connection::class), new RequestStack()),
        );

        $sender->send($email);

        static::assertIsArray($payload);

        return $payload;
    }
}
