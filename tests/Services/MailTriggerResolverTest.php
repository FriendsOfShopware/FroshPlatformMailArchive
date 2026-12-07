<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Tests\Services;

use Doctrine\DBAL\Connection;
use Frosh\MailArchive\Services\MailTriggerResolver;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopware\Core\Framework\Api\Context\AdminApiSource;
use Shopware\Core\Framework\Api\Context\SystemSource;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\MessageQueue\ScheduledTask\ScheduledTask;
use Shopware\Core\PlatformRequest;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\ConsoleEvents;
use Symfony\Component\Console\Event\ConsoleCommandEvent;
use Symfony\Component\Console\Event\ConsoleTerminateEvent;
use Symfony\Component\Console\Input\ArrayInput;
use Symfony\Component\Console\Output\NullOutput;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\RequestStack;
use Symfony\Component\Messenger\Envelope;
use Symfony\Component\Messenger\Event\WorkerMessageFailedEvent;
use Symfony\Component\Messenger\Event\WorkerMessageHandledEvent;
use Symfony\Component\Messenger\Event\WorkerMessageReceivedEvent;

/**
 * @internal
 */
#[CoversClass(MailTriggerResolver::class)]
class MailTriggerResolverTest extends TestCase
{
    private const USER_ID = '018f8dd0865b7f37a99b37e811b91a01';
    private const INTEGRATION_ID = '018f8dd0865b7f37a99b37e811b91a02';

    private RequestStack $requestStack;

    private ?string $integrationLabel = 'ERP connector';

    private MailTriggerResolver $resolver;

    protected function setUp(): void
    {
        $this->requestStack = new RequestStack();
        $this->integrationLabel = 'ERP connector';

        $connection = $this->createStub(Connection::class);
        $connection->method('fetchOne')->willReturnCallback(fn () => $this->integrationLabel ?? false);

        $this->resolver = new MailTriggerResolver($connection, $this->requestStack);
    }

    public function testNothingRunningIsUnknown(): void
    {
        static::assertSame(['type' => 'unknown', 'detail' => null, 'userId' => null], $this->resolver->resolve());
    }

    public function testAdminUser(): void
    {
        $this->pushRequest('api.order.update', ['api'], new Context(new AdminApiSource(self::USER_ID)));

        static::assertSame(['type' => 'admin', 'detail' => null, 'userId' => self::USER_ID], $this->resolver->resolve());
    }

    public function testIntegrationUsesItsLabel(): void
    {
        $this->pushRequest('api.order.update', ['api'], new Context(new AdminApiSource(null, self::INTEGRATION_ID)));

        static::assertSame(['type' => 'integration', 'detail' => 'ERP connector', 'userId' => null], $this->resolver->resolve());
    }

    public function testLongIntegrationLabelIsCutToTheColumnLength(): void
    {
        $this->integrationLabel = str_repeat('ä', 300);
        $this->pushRequest('api.order.update', ['api'], new Context(new AdminApiSource(null, self::INTEGRATION_ID)));

        static::assertSame(str_repeat('ä', 255), $this->resolver->resolve()['detail']);
    }

    public function testIntegrationWithoutLabelHasNoDetail(): void
    {
        $this->integrationLabel = null;
        $this->pushRequest('api.order.update', ['api'], new Context(new AdminApiSource(null, self::INTEGRATION_ID)));

        static::assertSame(['type' => 'integration', 'detail' => null, 'userId' => null], $this->resolver->resolve());
    }

    public function testStorefront(): void
    {
        $this->pushRequest('frontend.account.register.save', ['storefront'], new Context(new SystemSource()));

        static::assertSame(['type' => 'storefront', 'detail' => 'frontend.account.register.save', 'userId' => null], $this->resolver->resolve());
    }

    public function testStoreApi(): void
    {
        $this->pushRequest('store-api.account.register', ['store-api']);

        static::assertSame(['type' => 'store_api', 'detail' => 'store-api.account.register', 'userId' => null], $this->resolver->resolve());
    }

    public function testUnauthenticatedRouteIsHttp(): void
    {
        $this->pushRequest('payment.finalize.transaction', []);

        static::assertSame(['type' => 'http', 'detail' => 'payment.finalize.transaction', 'userId' => null], $this->resolver->resolve());
    }

    public function testRequestWithoutRouteIsHttpWithoutDetail(): void
    {
        $this->requestStack->push(new Request());

        static::assertSame(['type' => 'http', 'detail' => null, 'userId' => null], $this->resolver->resolve());
    }

    public function testScheduledTaskMessage(): void
    {
        $this->resolver->onWorkerMessageReceived(new WorkerMessageReceivedEvent(new Envelope(new TriggerTestTask()), 'async'));

        static::assertSame(['type' => 'scheduled_task', 'detail' => 'frosh.test_task', 'userId' => null], $this->resolver->resolve());
    }

    public function testOtherMessageIsQueueWithShortClassName(): void
    {
        $this->resolver->onWorkerMessageReceived(new WorkerMessageReceivedEvent(new Envelope(new TriggerTestMessage()), 'async'));

        static::assertSame(['type' => 'queue', 'detail' => 'TriggerTestMessage', 'userId' => null], $this->resolver->resolve());
    }

    public function testConsoleCommand(): void
    {
        $this->startCommand('frosh:mail-archive:cleanup');

        static::assertSame(['type' => 'cli', 'detail' => 'frosh:mail-archive:cleanup', 'userId' => null], $this->resolver->resolve());
    }

    public function testWorkerMessageBeatsConsoleCommand(): void
    {
        $this->startCommand('messenger:consume');
        $this->resolver->onWorkerMessageReceived(new WorkerMessageReceivedEvent(new Envelope(new TriggerTestTask()), 'async'));

        static::assertSame('scheduled_task', $this->resolver->resolve()['type']);

        $this->resolver->onWorkerMessageDone(new WorkerMessageHandledEvent(new Envelope(new TriggerTestTask()), 'async'));

        // the worker command is still running, but no message is handled any more
        static::assertSame(['type' => 'cli', 'detail' => 'messenger:consume', 'userId' => null], $this->resolver->resolve());
    }

    public function testStateIsResetAfterHandledAndFailedMessages(): void
    {
        $envelope = new Envelope(new TriggerTestMessage());

        $this->resolver->onWorkerMessageReceived(new WorkerMessageReceivedEvent($envelope, 'async'));
        $this->resolver->onWorkerMessageDone(new WorkerMessageHandledEvent($envelope, 'async'));
        static::assertSame('unknown', $this->resolver->resolve()['type']);

        $this->resolver->onWorkerMessageReceived(new WorkerMessageReceivedEvent($envelope, 'async'));
        $this->resolver->onWorkerMessageDone(new WorkerMessageFailedEvent($envelope, 'async', new \RuntimeException('failed')));
        static::assertSame('unknown', $this->resolver->resolve()['type']);
    }

    public function testCommandIsForgottenWhenItTerminates(): void
    {
        $command = $this->startCommand('frosh:mail-archive:cleanup');
        $this->resolver->onTerminate(new ConsoleTerminateEvent($command, new ArrayInput([]), new NullOutput(), 0));

        static::assertSame('unknown', $this->resolver->resolve()['type']);
    }

    public function testSubscribesToTheWorkerAndConsoleEvents(): void
    {
        $events = MailTriggerResolver::getSubscribedEvents();

        static::assertArrayHasKey(WorkerMessageReceivedEvent::class, $events);
        static::assertArrayHasKey(WorkerMessageHandledEvent::class, $events);
        static::assertArrayHasKey(WorkerMessageFailedEvent::class, $events);
        static::assertArrayHasKey(ConsoleEvents::COMMAND, $events);
        static::assertArrayHasKey(ConsoleEvents::TERMINATE, $events);
    }

    /**
     * @param list<string> $scopes
     */
    private function pushRequest(string $route, array $scopes, ?Context $context = null): void
    {
        $request = new Request();
        $request->attributes->set('_route', $route);
        $request->attributes->set(PlatformRequest::ATTRIBUTE_ROUTE_SCOPE, $scopes);

        if ($context instanceof Context) {
            $request->attributes->set(PlatformRequest::ATTRIBUTE_CONTEXT_OBJECT, $context);
        }

        $this->requestStack->push($request);
    }

    private function startCommand(string $name): Command
    {
        $command = new Command($name);
        $this->resolver->onCommand(new ConsoleCommandEvent($command, new ArrayInput([]), new NullOutput()));

        return $command;
    }
}

/**
 * @internal
 */
class TriggerTestMessage
{
}

/**
 * @internal
 */
class TriggerTestTask extends ScheduledTask
{
    public static function getTaskName(): string
    {
        return 'frosh.test_task';
    }

    public static function getDefaultInterval(): int
    {
        return 60;
    }
}
