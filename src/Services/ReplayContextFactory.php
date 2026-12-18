<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Services;

use Frosh\MailArchive\Content\MailArchive\MailArchiveException;
use Shopware\Core\Checkout\Cart\Order\OrderConverter;
use Shopware\Core\Checkout\Customer\CustomerCollection;
use Shopware\Core\Checkout\Order\OrderCollection;
use Shopware\Core\Checkout\Order\OrderEntity;
use Shopware\Core\Defaults;
use Shopware\Core\Framework\Api\Context\SystemSource;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopware\Core\Framework\Event\CustomerAware;
use Shopware\Core\Framework\Event\MailAware;
use Shopware\Core\Framework\Event\OrderAware;
use Shopware\Core\Framework\Uuid\Uuid;
use Shopware\Core\PlatformRequest;
use Shopware\Core\System\SalesChannel\Context\SalesChannelContextRestorer;
use Shopware\Core\System\SalesChannel\Context\SalesChannelContextService;
use Shopware\Core\System\SalesChannel\Context\SalesChannelContextServiceInterface;
use Shopware\Core\System\SalesChannel\Context\SalesChannelContextServiceParameters;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\RequestStack;

/**
 * Builds the context a stored flow is restored with, the way Shopware's delayed flow actions do it:
 * from the order if there is one, else from the customer, else from the sales channel.
 * Language and currency come from the order or customer, so the mail is rendered as for them.
 */
class ReplayContextFactory
{
    /**
     * @param EntityRepository<OrderCollection> $orderRepository
     * @param EntityRepository<CustomerCollection> $customerRepository
     */
    public function __construct(
        private readonly EntityRepository $orderRepository,
        private readonly EntityRepository $customerRepository,
        private readonly OrderConverter $orderConverter,
        private readonly SalesChannelContextRestorer $salesChannelContextRestorer,
        #[Autowire(service: SalesChannelContextService::class)]
        private readonly SalesChannelContextServiceInterface $salesChannelContextService,
        private readonly ?RequestStack $requestStack = null,
    ) {
    }

    /**
     * @param array<string, mixed> $stored
     *
     * @throws MailArchiveException when the order or customer of the mail was deleted
     */
    public function create(array $stored, ?string $languageId, ?string $currencyId): Context
    {
        // Building a sales channel context writes it into the current request (SalesChannelContextService::get()).
        // The re-render runs inside an admin API request, which must keep its own context, token and trigger.
        $request = $this->requestStack?->getCurrentRequest();
        $attributes = [];
        foreach ([PlatformRequest::ATTRIBUTE_CONTEXT_OBJECT, PlatformRequest::ATTRIBUTE_SALES_CHANNEL_CONTEXT_OBJECT] as $name) {
            $attributes[$name] = $request?->attributes->has($name) ? [$request->attributes->get($name)] : null;
        }
        $token = $request?->headers->has(PlatformRequest::HEADER_CONTEXT_TOKEN) ? $request->headers->get(PlatformRequest::HEADER_CONTEXT_TOKEN) : null;

        try {
            return $this->createContext($stored, $languageId, $currencyId);
        } finally {
            if ($request !== null) {
                foreach ($attributes as $name => $value) {
                    $value === null ? $request->attributes->remove($name) : $request->attributes->set($name, $value[0]);
                }
                $token === null ? $request->headers->remove(PlatformRequest::HEADER_CONTEXT_TOKEN) : $request->headers->set(PlatformRequest::HEADER_CONTEXT_TOKEN, $token);
            }
        }
    }

    /**
     * @param array<string, mixed> $stored
     */
    private function createContext(array $stored, ?string $languageId, ?string $currencyId): Context
    {
        $context = new Context(new SystemSource());

        $orderId = $stored[OrderAware::ORDER_ID] ?? null;
        if (\is_string($orderId) && $orderId !== '') {
            return $this->orderConverter->assembleSalesChannelContext($this->loadOrder($orderId, $context), $context)->getContext();
        }

        $customerId = $stored[CustomerAware::CUSTOMER_ID] ?? null;
        if (\is_string($customerId) && $customerId !== '') {
            // Checked here: restoreByCustomer() reports a missing customer with an exception whose type changed between versions
            if ($this->customerRepository->searchIds(new Criteria([$customerId]), $context)->firstId() === null) {
                throw MailArchiveException::rerenderDataGone('customer', $customerId);
            }

            return $this->salesChannelContextRestorer->restoreByCustomer($customerId, $context)->getContext();
        }

        $salesChannelId = $stored[MailAware::SALES_CHANNEL_ID] ?? null;

        return $this->salesChannelContextService->get(
            new SalesChannelContextServiceParameters(
                \is_string($salesChannelId) && $salesChannelId !== '' ? $salesChannelId : Defaults::SALES_CHANNEL_TYPE_API,
                Uuid::randomHex(),
                $languageId !== null && Uuid::isValid($languageId) ? $languageId : $context->getLanguageId(),
                $currencyId !== null && Uuid::isValid($currencyId) ? $currencyId : $context->getCurrencyId(),
                null,
                $context,
            )
        )->getContext();
    }

    private function loadOrder(string $orderId, Context $context): OrderEntity
    {
        $associations = ['orderCustomer', 'transactions.stateMachineState', 'deliveries'];
        // 6.7 reads the shipping address from the primary delivery; the association does not exist in 6.6
        if ((new \ReflectionClass(OrderEntity::class))->hasMethod('getPrimaryOrderDelivery')) {
            $associations[] = 'primaryOrderDelivery';
        }

        $criteria = (new Criteria([$orderId]))->addAssociations($associations);

        $order = $this->orderRepository->search($criteria, $context)->getEntities()->first();
        if (!$order instanceof OrderEntity) {
            throw MailArchiveException::rerenderDataGone('order', $orderId);
        }

        return $order;
    }
}
