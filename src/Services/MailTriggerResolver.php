<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Services;

use Doctrine\DBAL\Connection;
use Shopware\Core\Framework\Api\Context\AdminApiSource;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\MessageQueue\ScheduledTask\ScheduledTask;
use Shopware\Core\Framework\Uuid\Uuid;
use Shopware\Core\PlatformRequest;
use Symfony\Component\Console\ConsoleEvents;
use Symfony\Component\Console\Event\ConsoleCommandEvent;
use Symfony\Component\Console\Event\ConsoleTerminateEvent;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\RequestStack;
use Symfony\Component\Messenger\Event\WorkerMessageFailedEvent;
use Symfony\Component\Messenger\Event\WorkerMessageHandledEvent;
use Symfony\Component\Messenger\Event\WorkerMessageReceivedEvent;

/**
 * Remembers what is currently running (worker message, console command) and tells the archive
 * what triggered a mail. Holds no state besides that and has no side effects.
 */
class MailTriggerResolver implements EventSubscriberInterface
{
    public const TYPE_STOREFRONT = 'storefront';
    public const TYPE_STORE_API = 'store_api';
    public const TYPE_ADMIN = 'admin';
    public const TYPE_INTEGRATION = 'integration';
    public const TYPE_HTTP = 'http';
    public const TYPE_QUEUE = 'queue';
    public const TYPE_SCHEDULED_TASK = 'scheduled_task';
    public const TYPE_CLI = 'cli';
    public const TYPE_UNKNOWN = 'unknown';

    private const DETAIL_MAX_LENGTH = 255;

    private ?object $workerMessage = null;

    private ?string $commandName = null;

    public function __construct(
        private readonly Connection $connection,
        private readonly RequestStack $requestStack,
    ) {
    }

    public static function getSubscribedEvents(): array
    {
        return [
            WorkerMessageReceivedEvent::class => 'onWorkerMessageReceived',
            WorkerMessageHandledEvent::class => 'onWorkerMessageDone',
            WorkerMessageFailedEvent::class => 'onWorkerMessageDone',
            ConsoleEvents::COMMAND => 'onCommand',
            ConsoleEvents::TERMINATE => 'onTerminate',
        ];
    }

    public function onWorkerMessageReceived(WorkerMessageReceivedEvent $event): void
    {
        $this->workerMessage = $event->getEnvelope()->getMessage();
    }

    public function onWorkerMessageDone(WorkerMessageHandledEvent|WorkerMessageFailedEvent $event): void
    {
        $this->workerMessage = null;
    }

    public function onCommand(ConsoleCommandEvent $event): void
    {
        $this->commandName = $event->getCommand()?->getName();
    }

    public function onTerminate(ConsoleTerminateEvent $event): void
    {
        $this->commandName = null;
    }

    /**
     * @return array{type: string, detail: string|null, userId: string|null}
     */
    public function resolve(): array
    {
        if ($this->workerMessage !== null) {
            if ($this->workerMessage instanceof ScheduledTask) {
                return $this->result(self::TYPE_SCHEDULED_TASK, $this->workerMessage::getTaskName());
            }

            return $this->result(self::TYPE_QUEUE, (new \ReflectionClass($this->workerMessage))->getShortName());
        }

        $request = $this->requestStack->getMainRequest();
        if ($request instanceof Request) {
            return $this->resolveRequest($request);
        }

        if ($this->commandName !== null) {
            return $this->result(self::TYPE_CLI, $this->commandName);
        }

        return $this->result(self::TYPE_UNKNOWN);
    }

    /**
     * @return array{type: string, detail: string|null, userId: string|null}
     */
    private function resolveRequest(Request $request): array
    {
        $context = $request->attributes->get(PlatformRequest::ATTRIBUTE_CONTEXT_OBJECT);
        $source = $context instanceof Context ? $context->getSource() : null;

        if ($source instanceof AdminApiSource) {
            if ($source->getUserId() !== null) {
                return $this->result(self::TYPE_ADMIN, null, $source->getUserId());
            }

            if ($source->getIntegrationId() !== null) {
                return $this->result(self::TYPE_INTEGRATION, $this->getIntegrationLabel($source->getIntegrationId()));
            }
        }

        $route = $request->attributes->get('_route');
        $route = \is_string($route) && $route !== '' ? $route : null;
        $scopes = (array) $request->attributes->get(PlatformRequest::ATTRIBUTE_ROUTE_SCOPE, []);

        if (\in_array('storefront', $scopes, true)) {
            return $this->result(self::TYPE_STOREFRONT, $route);
        }

        if (\in_array('store-api', $scopes, true)) {
            return $this->result(self::TYPE_STORE_API, $route);
        }

        return $this->result(self::TYPE_HTTP, $route);
    }

    private function getIntegrationLabel(string $integrationId): ?string
    {
        $label = $this->connection->fetchOne(
            'SELECT `label` FROM `integration` WHERE `id` = :id',
            ['id' => Uuid::fromHexToBytes($integrationId)],
        );

        return \is_string($label) && $label !== '' ? $label : null;
    }

    /**
     * @return array{type: string, detail: string|null, userId: string|null}
     */
    private function result(string $type, ?string $detail = null, ?string $userId = null): array
    {
        // trigger_detail is VARCHAR(255): a longer value (an integration label may have 500) would make the archive write fail
        if ($detail !== null) {
            $detail = mb_substr($detail, 0, self::DETAIL_MAX_LENGTH);
        }

        return ['type' => $type, 'detail' => $detail, 'userId' => $userId];
    }
}
