<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Tests\Subscriber;

use Frosh\MailArchive\Services\FlowReplayPayload;
use Frosh\MailArchive\Subscriber\SendMailActionSubscriber;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopware\Core\Content\Flow\Dispatching\FlowState;
use Shopware\Core\Content\Flow\Dispatching\StorableFlow;
use Shopware\Core\Content\Flow\Events\FlowSendMailActionEvent;
use Shopware\Core\Content\MailTemplate\MailTemplateEntity;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\Validation\DataBag\DataBag;

/**
 * @internal
 */
#[CoversClass(SendMailActionSubscriber::class)]
#[CoversClass(FlowReplayPayload::class)]
class SendMailActionSubscriberTest extends TestCase
{
    private const ORDER_ID = '018f8dd0865b7f37a99b37e811b91a02';
    private const FLOW_ID = '018f8dd0865b7f37a99b37e811b91a03';

    public function testReplayPayloadTravelsWithTheMailData(): void
    {
        $stored = [
            'orderId' => self::ORDER_ID,
            'salesChannelId' => '018f8dd0865b7f37a99b37e811b91a05',
            'mailStruct' => ['recipients' => ['customer@example.com' => 'Jane'], 'bcc' => null, 'cc' => null],
            'contactFormData' => ['email' => 'jane@example.com', 'comment' => 'Hello'],
        ];
        $config = ['recipient' => ['type' => 'default'], 'mailTemplateId' => '018f8dd0865b7f37a99b37e811b91a04', 'documentTypeIds' => []];
        $dataBag = $this->dispatch($stored, $config);

        $payload = FlowReplayPayload::fromMailData($dataBag->all());

        static::assertIsArray($payload);
        static::assertSame('checkout.order.placed', $payload['eventName']);
        static::assertSame(self::FLOW_ID, $payload['flowId']);
        static::assertSame($stored, $payload['stored']);
        static::assertSame($config, $payload['config']);
        static::assertSame(Context::createDefaultContext()->getLanguageId(), $payload['languageId']);
        static::assertSame(Context::createDefaultContext()->getCurrencyId(), $payload['currencyId']);
        static::assertSame(self::ORDER_ID, $dataBag->get('orderId'));
        static::assertSame(self::FLOW_ID, $dataBag->get('flowId'));
    }

    public function testFlowThatCannotBeStoredAsJsonHasNoReplay(): void
    {
        $dataBag = $this->dispatch(['orderId' => self::ORDER_ID, 'amount' => \NAN], []);

        static::assertFalse($dataBag->has(FlowReplayPayload::DATA_KEY));
        static::assertSame(self::ORDER_ID, $dataBag->get('orderId'));
    }

    /**
     * @param array<string, mixed> $stored
     * @param array<string, mixed> $config
     */
    private function dispatch(array $stored, array $config): DataBag
    {
        $flow = new StorableFlow('checkout.order.placed', Context::createDefaultContext(), $stored, ['orderId' => self::ORDER_ID]);
        $flow->setConfig($config);
        $state = new FlowState();
        $state->flowId = self::FLOW_ID;
        $flow->setFlowState($state);

        $dataBag = new DataBag();
        (new SendMailActionSubscriber())->onSendMailAction(new FlowSendMailActionEvent($dataBag, new MailTemplateEntity(), $flow));

        return $dataBag;
    }
}
