<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Subscriber;

use Frosh\MailArchive\Services\FlowReplayPayload;
use Shopware\Core\Content\Flow\Events\FlowSendMailActionEvent;
use Shopware\Core\Framework\Event\CustomerAware;
use Shopware\Core\Framework\Event\OrderAware;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

class SendMailActionSubscriber implements EventSubscriberInterface
{
    public static function getSubscribedEvents(): array
    {
        return [
            FlowSendMailActionEvent::class => 'onSendMailAction',
        ];
    }

    public function onSendMailAction(FlowSendMailActionEvent $e): void
    {
        $flow = $e->getStorableFlow();
        $customerId = $flow->getData(CustomerAware::CUSTOMER_ID);
        $orderId = $flow->getData(OrderAware::ORDER_ID);
        $flowId = $flow->getFlowState()->flowId;

        $e->getDataBag()->set('customerId', $customerId);
        $e->getDataBag()->set('orderId', $orderId);
        $e->getDataBag()->set('flowId', $flowId);

        // Only stored if the mail fails to render (FailedMailSubscriber), so it can be rendered again later
        $replay = FlowReplayPayload::encode($flow);
        if ($replay !== null) {
            $e->getDataBag()->set(FlowReplayPayload::DATA_KEY, $replay);
        }
    }
}
