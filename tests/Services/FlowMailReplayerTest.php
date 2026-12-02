<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Tests\Services;

use Frosh\MailArchive\Content\MailArchive\MailArchiveException;
use Frosh\MailArchive\Services\FlowMailReplayer;
use Frosh\MailArchive\Services\ReplayContextFactory;
use Monolog\Level;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;
use Shopware\Core\Content\Flow\Dispatching\Action\SendMailAction;
use Shopware\Core\Content\Flow\Dispatching\FlowFactory;
use Shopware\Core\Content\Flow\Dispatching\StorableFlow;
use Shopware\Core\Content\MailTemplate\Service\Event\MailErrorEvent;
use Shopware\Core\Content\MailTemplate\Service\Event\MailSentEvent;
use Shopware\Core\Framework\Context;
use Shopware\Core\Content\Flow\Dispatching\Action\FlowAction;
use Symfony\Component\EventDispatcher\EventDispatcher;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\Mime\Address;

/**
 * @internal
 */
#[CoversClass(FlowMailReplayer::class)]
class FlowMailReplayerTest extends TestCase
{
    private const ORDER_ID = '018f8dd0865b7f37a99b37e811b91a02';
    private const FLOW_ID = '018f8dd0865b7f37a99b37e811b91a03';

    private FlowMailReplayer $replayer;

    private ?StorableFlow $handledFlow = null;

    public function testFlowIsRestoredAndTheMailActionRunsAgain(): void
    {
        $this->replayer = $this->createReplayer(function (): void {
            $this->replayer->onMailSent($this->mailSentEvent());
        });

        $this->replayer->replay($this->payload(), null);

        static::assertInstanceOf(StorableFlow::class, $this->handledFlow);
        static::assertSame('checkout.order.placed', $this->handledFlow->getName());
        static::assertSame(['orderId' => self::ORDER_ID, 'salesChannelId' => '018f8dd0865b7f37a99b37e811b91a05'], $this->handledFlow->stored());
        static::assertSame(['recipient' => ['type' => 'default'], 'mailTemplateId' => '018f8dd0865b7f37a99b37e811b91a04'], $this->handledFlow->getConfig());
        static::assertSame(self::FLOW_ID, $this->handledFlow->getFlowState()->flowId);
    }

    public function testRecipientOverrideReplacesTheRecipientsOfTheFlowAction(): void
    {
        $this->replayer = $this->createReplayer(function (): void {
            $this->replayer->onMailSent($this->mailSentEvent());
        });

        $this->replayer->replay($this->payload(), [new Address('other@example.com', 'Other'), new Address('third@example.com')]);

        static::assertInstanceOf(StorableFlow::class, $this->handledFlow);
        static::assertSame(
            ['type' => 'custom', 'data' => ['other@example.com' => 'Other', 'third@example.com' => '']],
            $this->handledFlow->getConfig()['recipient'],
        );
    }

    public function testRenderingFailingAgainIsReportedWithTheNewError(): void
    {
        if (!(new \ReflectionClass(MailErrorEvent::class))->hasMethod('getMail')) {
            static::markTestSkipped('MailErrorEvent carries the mail data only since Shopware 6.7.16');
        }

        $this->replayer = $this->createReplayer(function (): void {
            $this->replayer->onMailError(new MailErrorEvent(
                Context::createDefaultContext(),
                Level::Warning,
                new \RuntimeException('Unknown "foo" filter'),
                'Could not render Mail-Content (text/html) with error message: Unknown "foo" filter',
                null,
                [],
                [],
            ));
        });

        $this->expectExceptionObject(MailArchiveException::rerenderFailed('Could not render Mail-Content (text/html) with error message: Unknown "foo" filter'));

        $this->replayer->replay($this->payload(), null);
    }

    public function testWarningsAboutSkippedAttachmentsDoNotCountAsFailure(): void
    {
        $this->replayer = $this->createReplayer(function (): void {
            $this->replayer->onMailError(new MailErrorEvent(Context::createDefaultContext(), Level::Warning, null, 'Media "x" has an external URL', null, [], []));
            $this->replayer->onMailSent($this->mailSentEvent());
        });

        $this->replayer->replay($this->payload(), null);

        static::assertInstanceOf(StorableFlow::class, $this->handledFlow);
    }

    public function testFlowActionThatSendsNothingIsReported(): void
    {
        $this->replayer = $this->createReplayer(static function (): void {
            // e.g. the mail template was deleted: SendMailAction returns without a word
        });

        $this->expectExceptionObject(MailArchiveException::rerenderNotSent());

        $this->replayer->replay($this->payload(), null);
    }

    public function testExceptionOfTheFlowActionIsReported(): void
    {
        $this->replayer = $this->createReplayer(static function (): void {
            throw new \RuntimeException('Not have data from MailAware');
        });

        $this->expectExceptionObject(MailArchiveException::rerenderFailed('Not have data from MailAware'));

        $this->replayer->replay($this->payload(), null);
    }

    public function testDeletedOrderIsReportedAsDataGone(): void
    {
        $contextFactory = $this->createStub(ReplayContextFactory::class);
        $contextFactory->method('create')->willThrowException(MailArchiveException::rerenderDataGone('order', self::ORDER_ID));
        $sendMailAction = $this->createMock(SendMailAction::class);
        $sendMailAction->expects($this->never())->method('handleFlow');
        $replayer = new FlowMailReplayer($contextFactory, new NullLogger(), new EventDispatcher(), new FlowFactory([]), $sendMailAction);

        $this->expectExceptionObject(MailArchiveException::rerenderDataGone('order', self::ORDER_ID));

        $replayer->replay($this->payload(), null);
    }

    public function testUnexpectedErrorWhileRestoringIsReportedAsNotPossible(): void
    {
        $contextFactory = $this->createStub(ReplayContextFactory::class);
        $contextFactory->method('create')->willThrowException(new \TypeError('Argument #1 must be of type OrderEntity'));
        $replayer = new FlowMailReplayer($contextFactory, new NullLogger(), new EventDispatcher(), new FlowFactory([]), $this->createStub(SendMailAction::class));

        $this->expectExceptionObject(MailArchiveException::rerenderUnavailable('Argument #1 must be of type OrderEntity'));

        $replayer->replay($this->payload(), null);
    }

    public function testIncompletePayloadIsReportedAsNotPossible(): void
    {
        $replayer = new FlowMailReplayer($this->createStub(ReplayContextFactory::class), new NullLogger(), new EventDispatcher(), new FlowFactory([]), $this->createStub(SendMailAction::class));

        $this->expectExceptionObject(MailArchiveException::rerenderUnavailable('the stored flow data is incomplete'));

        $replayer->replay(['version' => 1, 'eventName' => 'checkout.order.placed'], null);
    }

    public function testMissingFlowServicesAreReportedAsNotPossible(): void
    {
        $replayer = new FlowMailReplayer($this->createStub(ReplayContextFactory::class), new NullLogger(), new EventDispatcher());

        $this->expectExceptionObject(MailArchiveException::rerenderUnavailable('this Shopware version does not provide the flow services'));

        $replayer->replay($this->payload(), null);
    }

    public function testEventsOutsideAReplayAreIgnored(): void
    {
        $this->replayer = $this->createReplayer(static function (): void {
        });
        $this->replayer->onMailSent($this->mailSentEvent());

        $this->expectExceptionObject(MailArchiveException::rerenderNotSent());

        $this->replayer->replay($this->payload(), null);
    }

    public function testIsNoEventSubscriberSoNormalMailsNeverBuildIt(): void
    {
        // As a subscriber of MailSentEvent the container builds the replayer, and with it the flow services,
        // for every mail. A decorated mail action of another plugin then stopped every mail (Pickware ZUGFeRD).
        static::assertNotInstanceOf(EventSubscriberInterface::class, $this->createReplayer(static function (): void {
        }, expectHandle: false));
    }

    public function testAcceptsAMailActionDecoratedByAnotherPlugin(): void
    {
        $dispatcher = new EventDispatcher();
        $decorated = new class($dispatcher, $this->mailSentEvent()) extends FlowAction {
            public function __construct(private readonly EventDispatcher $dispatcher, private readonly MailSentEvent $event)
            {
            }

            public function requirements(): array
            {
                return [];
            }

            public function handleFlow(StorableFlow $flow): void
            {
                $this->dispatcher->dispatch($this->event);
            }

            public static function getName(): string
            {
                return 'action.mail.send';
            }
        };
        $contextFactory = $this->createStub(ReplayContextFactory::class);
        $contextFactory->method('create')->willReturn(Context::createDefaultContext());
        $replayer = new FlowMailReplayer($contextFactory, new NullLogger(), $dispatcher, new FlowFactory([]), $decorated);

        $replayer->replay($this->payload(), null);

        static::assertSame([], $dispatcher->getListeners(MailSentEvent::class));
        static::assertSame([], $dispatcher->getListeners(MailErrorEvent::class));
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(): array
    {
        return [
            'version' => 1,
            'eventName' => 'checkout.order.placed',
            'flowId' => self::FLOW_ID,
            'stored' => ['orderId' => self::ORDER_ID, 'salesChannelId' => '018f8dd0865b7f37a99b37e811b91a05'],
            'config' => ['recipient' => ['type' => 'default'], 'mailTemplateId' => '018f8dd0865b7f37a99b37e811b91a04'],
            'languageId' => '2fbb5fe2e29a4d70aa5854ce7ce3e20b',
            'currencyId' => 'b7d2554b0ce847cd82f3ac9bd1c0dfca',
        ];
    }

    private function createReplayer(\Closure $whileHandling, bool $expectHandle = true): FlowMailReplayer
    {
        $contextFactory = $this->createStub(ReplayContextFactory::class);
        $contextFactory->method('create')->willReturn(Context::createDefaultContext());

        $sendMailAction = $this->createMock(SendMailAction::class);
        $sendMailAction->expects($expectHandle ? $this->once() : $this->never())->method('handleFlow')->willReturnCallback(
            function (StorableFlow $flow) use ($whileHandling): void {
                $this->handledFlow = $flow;
                $whileHandling();
            },
        );

        return new FlowMailReplayer($contextFactory, new NullLogger(), new EventDispatcher(), new FlowFactory([]), $sendMailAction);
    }

    private function mailSentEvent(): MailSentEvent
    {
        return new MailSentEvent('Subject', ['customer@example.com' => 'Jane'], ['text/html' => '<p>Hi</p>'], Context::createDefaultContext());
    }
}
