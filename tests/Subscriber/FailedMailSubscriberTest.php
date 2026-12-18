<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Tests\Subscriber;

use Doctrine\DBAL\Connection;
use Frosh\MailArchive\Content\MailArchive\MailArchiveEntity;
use Frosh\MailArchive\Services\FlowReplayPayload;
use Frosh\MailArchive\Services\MailErrorClassifier;
use Frosh\MailArchive\Services\MailSender;
use Frosh\MailArchive\Services\MailTriggerResolver;
use Frosh\MailArchive\Services\SourceMailResolver;
use Frosh\MailArchive\Subscriber\FailedMailSubscriber;
use Monolog\Level;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;
use Psr\Log\NullLogger;
use Shopware\Core\Content\MailTemplate\Service\Event\MailErrorEvent;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\DataAbstractionLayer\EntityCollection;
use Shopware\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopware\Core\Framework\DataAbstractionLayer\Event\EntityWrittenContainerEvent;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopware\Core\Framework\Event\NestedEventCollection;
use Shopware\Core\System\SystemConfig\SystemConfigService;
use Shopware\Core\Test\Stub\DataAbstractionLayer\StaticEntityRepository;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\RequestStack;
use Symfony\Component\Mime\Email;

/**
 * @internal
 */
#[CoversClass(FailedMailSubscriber::class)]
#[CoversClass(MailErrorClassifier::class)]
class FailedMailSubscriberTest extends TestCase
{
    private const SALES_CHANNEL_ID = '018f8dd0865b7f37a99b37e811b91a05';
    private const ORDER_ID = '018f8dd0865b7f37a99b37e811b91a02';
    private const CUSTOMER_ID = '018f8dd0865b7f37a99b37e811b91a01';
    private const FLOW_ID = '018f8dd0865b7f37a99b37e811b91a03';
    private const TEMPLATE_ID = '018f8dd0865b7f37a99b37e811b91a04';

    protected function setUp(): void
    {
        if (!(new \ReflectionClass(MailErrorEvent::class))->hasMethod('getMail')) {
            static::markTestSkipped('MailErrorEvent carries the mail data only since Shopware 6.7.16');
        }
    }

    public function testMailWhoseContentCouldNotBeRenderedIsArchivedAsFailed(): void
    {
        $replay = ['version' => 1, 'eventName' => 'checkout.order.placed', 'flowId' => self::FLOW_ID, 'stored' => ['orderId' => self::ORDER_ID], 'config' => ['mailTemplateId' => self::TEMPLATE_ID], 'languageId' => '2fbb5fe2e29a4d70aa5854ce7ce3e20b', 'currencyId' => 'b7d2554b0ce847cd82f3ac9bd1c0dfca'];
        $data = $this->mailData() + [FlowReplayPayload::DATA_KEY => json_encode($replay, \JSON_THROW_ON_ERROR)];

        $payload = $this->archive($this->renderError($data));

        static::assertIsArray($payload);
        static::assertSame(MailSender::TRANSPORT_STATE_FAILED, $payload['transportState']);
        static::assertSame('Could not render Mail-Content (text/html) with error message: Unexpected "}" of value "<"', $payload['errorMessage']);
        static::assertSame(['customer@example.com' => 'Jane Doe'], $payload['receiver']);
        static::assertSame(['shop@example.com' => 'Demo shop'], $payload['sender']);
        static::assertSame(['copy@example.com' => ''], $payload['cc']);
        static::assertSame([], $payload['bcc']);
        static::assertSame('Your order 10001', $payload['subject']);
        static::assertSame(self::SALES_CHANNEL_ID, $payload['salesChannelId']);
        static::assertSame(self::CUSTOMER_ID, $payload['customerId']);
        static::assertSame(self::ORDER_ID, $payload['orderId']);
        static::assertSame(self::FLOW_ID, $payload['flowId']);
        static::assertSame(self::TEMPLATE_ID, $payload['mailTemplateId']);
        static::assertSame($replay, $payload['flowReplay']);
        static::assertNull($payload['sourceMailId']);
        static::assertSame(MailTriggerResolver::TYPE_UNKNOWN, $payload['triggerType']);
        static::assertArrayNotHasKey('emlPath', $payload);
        static::assertArrayNotHasKey('htmlText', $payload);
    }

    public function testMailWithoutFlowIsArchivedWithoutReplay(): void
    {
        $payload = $this->archive($this->renderError($this->mailData()));

        static::assertIsArray($payload);
        static::assertNull($payload['flowReplay']);
    }

    public function testSenderFallsBackToTheShopAddress(): void
    {
        $data = $this->mailData();
        unset($data['senderMail']);

        $payload = $this->archive($this->renderError($data), true, null, [], 'info@shop.example');

        static::assertIsArray($payload);
        static::assertSame(['info@shop.example' => 'Demo shop'], $payload['sender']);
    }

    public function testMailWithEmptyBodyIsArchivedAsFailed(): void
    {
        $mail = (new Email())->from('shop@example.com')->to('customer@example.com')->subject('Rendered subject')->html('  ')->text('');
        $event = new MailErrorEvent(Context::createDefaultContext(), Level::Error, null, 'Mail body is null', null, [], $this->mailData(), $mail);

        $payload = $this->archive($event);

        static::assertIsArray($payload);
        static::assertSame('Mail body is null', $payload['errorMessage']);
        static::assertSame('Rendered subject', $payload['subject']);
        static::assertSame(['customer@example.com' => ''], $payload['receiver']);
    }

    public function testSkippedAttachmentIsNotArchived(): void
    {
        $mail = (new Email())->from('shop@example.com')->to('customer@example.com')->subject('Subject')->html('<p>Content</p>');
        $event = new MailErrorEvent(Context::createDefaultContext(), Level::Warning, null, 'Invalid attachment to mail provided, skipping this attachment', null, [], $this->mailData(), $mail);

        static::assertNull($this->archive($event));
    }

    public function testExternalMediaWarningWithoutMailIsNotArchived(): void
    {
        $event = new MailErrorEvent(Context::createDefaultContext(), Level::Warning, null, 'Media "x" has an external URL and cannot be attached to a mail, skipping this attachment', null, [], $this->mailData());

        static::assertNull($this->archive($event));
    }

    public function testMissingSenderAddressIsNotArchived(): void
    {
        $event = new MailErrorEvent(Context::createDefaultContext(), Level::Error, null, 'senderMail not configured for salesChannel: x', null, [], $this->mailData());

        static::assertNull($this->archive($event));
    }

    public function testNothingIsArchivedWhenTheSwitchIsOff(): void
    {
        static::assertNull($this->archive($this->renderError($this->mailData()), false));
    }

    public function testSwitchIsOnWhenTheConfigurationWasNeverSaved(): void
    {
        static::assertIsArray($this->archive($this->renderError($this->mailData()), null));
    }

    public function testRenderFailingAgainOnResendLandsInTheSameSendHistory(): void
    {
        $source = new MailArchiveEntity();
        $source->setId('018f8dd0865b7f37a99b37e811b91a09');
        $source->setSourceMailId('018f8dd0865b7f37a99b37e811b91a08');
        $request = new Request([], ['mailId' => $source->getId()]);
        $request->attributes->set('_route', SourceMailResolver::RESEND_ROUTE);
        $requestStack = new RequestStack();
        $requestStack->push($request);

        $payload = $this->archive($this->renderError($this->mailData()), null, $requestStack, [new EntityCollection([$source])]);

        static::assertIsArray($payload);
        static::assertSame('018f8dd0865b7f37a99b37e811b91a08', $payload['sourceMailId']);
    }

    public function testTransportErrorIsAddedToTheArchivedMail(): void
    {
        $archive = $this->archivedMail(MailSender::TRANSPORT_STATE_PENDING, null);
        $repository = new StaticEntityRepository([new EntityCollection([$archive])]);

        $this->subscriber($repository, true, null, $this->failOnErrorLog())->onMailError($this->transportError($archive->getId()));

        static::assertSame([[[
            'id' => $archive->getId(),
            'errorMessage' => 'Could not send mail with error message: Connection refused',
            'transportState' => MailSender::TRANSPORT_STATE_FAILED,
        ]]], $repository->updates);
        static::assertSame([], $repository->creates);
    }

    public function testTransportErrorIsAppendedToAnEarlierError(): void
    {
        $archive = $this->archivedMail(MailSender::TRANSPORT_STATE_FAILED, 'Greylisted');
        $repository = new StaticEntityRepository([new EntityCollection([$archive])]);

        $this->subscriber($repository, true, null, $this->failOnErrorLog())->onMailError($this->transportError($archive->getId()));

        static::assertSame([[[
            'id' => $archive->getId(),
            'errorMessage' => "Greylisted\nCould not send mail with error message: Connection refused",
        ]]], $repository->updates);
    }

    public function testTransportErrorAlreadyWrittenByTheTransportIsNotRepeated(): void
    {
        $archive = $this->archivedMail(MailSender::TRANSPORT_STATE_FAILED, 'Connection refused');
        $repository = new StaticEntityRepository([new EntityCollection([$archive])]);

        $this->subscriber($repository, true, null, $this->failOnErrorLog())->onMailError($this->transportError($archive->getId()));

        static::assertSame([], $repository->updates);
    }

    public function testArchivingErrorsDoNotBreakSending(): void
    {
        $repository = $this->createStub(EntityRepository::class);
        $repository->method('create')->willThrowException(new \RuntimeException('Unknown column error_message'));
        $logger = $this->createMock(LoggerInterface::class);
        $logger->expects($this->once())->method('error')->with(static::stringContains('Unknown column error_message'));

        $this->subscriber($repository, true, new RequestStack(), $logger)->onMailError($this->renderError($this->mailData()));
    }

    /**
     * @return array<string, mixed>
     */
    private function mailData(): array
    {
        return [
            'recipients' => ['customer@example.com' => 'Jane Doe'],
            'recipientsCc' => 'copy@example.com',
            'senderName' => 'Demo shop',
            'senderMail' => 'shop@example.com',
            'salesChannelId' => self::SALES_CHANNEL_ID,
            'templateId' => self::TEMPLATE_ID,
            'subject' => 'Your order 10001',
            'contentHtml' => '{{ order.orderNumber }',
            'contentPlain' => 'plain',
            'customerId' => self::CUSTOMER_ID,
            'orderId' => self::ORDER_ID,
            'flowId' => self::FLOW_ID,
        ];
    }

    /**
     * @param array<string, mixed> $data
     */
    private function renderError(array $data): MailErrorEvent
    {
        return new MailErrorEvent(
            Context::createDefaultContext(),
            Level::Warning,
            new \RuntimeException('Unexpected "}" of value "<"'),
            'Could not render Mail-Content (text/html) with error message: Unexpected "}" of value "<"',
            '{{ order.orderNumber }',
            ['eventName' => 'checkout.order.placed'],
            $data,
        );
    }

    private function transportError(string $archiveId): MailErrorEvent
    {
        $mail = (new Email())->from('shop@example.com')->to('customer@example.com')->subject('Subject')->html('<p>Content</p>');
        $mail->getHeaders()->addTextHeader(MailSender::FROSH_MESSAGE_ID_HEADER, $archiveId);
        $exception = new \RuntimeException('Could not send', 0, new \RuntimeException('Connection refused'));

        return new MailErrorEvent(Context::createDefaultContext(), Level::Error, $exception, 'Could not send mail with error message: Connection refused', '<p>Content</p>', [], [], $mail);
    }

    private function archivedMail(string $state, ?string $errorMessage): MailArchiveEntity
    {
        $archive = new MailArchiveEntity();
        $archive->setId('018f8dd0865b7f37a99b37e811b91a0a');
        $archive->setTransportState($state);
        $archive->setErrorMessage($errorMessage);

        return $archive;
    }

    /**
     * @param list<EntityCollection<MailArchiveEntity>> $searches
     *
     * @return array<string, mixed>|null
     */
    private function archive(MailErrorEvent $event, ?bool $enabled = true, ?RequestStack $requestStack = null, array $searches = [], string $shopAddress = ''): ?array
    {
        $payload = null;

        $searchRepository = new StaticEntityRepository($searches);
        $repository = $this->createStub(EntityRepository::class);
        $repository->method('search')->willReturnCallback(
            static fn (Criteria $criteria, Context $context) => $searchRepository->search($criteria, $context),
        );
        $repository->method('create')->willReturnCallback(function (array $data) use (&$payload) {
            $payload = $data[0];

            return new EntityWrittenContainerEvent(Context::createDefaultContext(), new NestedEventCollection(), []);
        });

        // An error inside the subscriber is only logged; it must not make "nothing archived" pass by accident
        $logger = $this->createMock(LoggerInterface::class);
        $logger->expects($this->never())->method('error');

        $this->subscriber($repository, $enabled, $requestStack, $logger, $shopAddress)->onMailError($event);

        return $payload;
    }

    private function failOnErrorLog(): LoggerInterface
    {
        $logger = $this->createMock(LoggerInterface::class);
        $logger->expects($this->never())->method('error');

        return $logger;
    }

    private function subscriber(
        EntityRepository $repository,
        ?bool $enabled = true,
        ?RequestStack $requestStack = null,
        ?LoggerInterface $logger = null,
        string $shopAddress = '',
    ): FailedMailSubscriber {
        $config = $this->createStub(SystemConfigService::class);
        $config->method('get')->willReturnCallback(
            static fn (string $key) => $key === FailedMailSubscriber::CONFIG_ARCHIVE_FAILED_MAILS ? $enabled : null,
        );
        $config->method('getString')->willReturnCallback(
            static fn (string $key) => $key === 'core.basicInformation.email' ? $shopAddress : '',
        );

        $requestStack ??= new RequestStack();

        return new FailedMailSubscriber(
            $repository,
            $config,
            new MailTriggerResolver($this->createStub(Connection::class), $requestStack),
            new SourceMailResolver($requestStack, $repository),
            $logger ?? new NullLogger(),
        );
    }
}
