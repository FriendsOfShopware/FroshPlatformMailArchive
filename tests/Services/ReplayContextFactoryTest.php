<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Tests\Services;

use Frosh\MailArchive\Content\MailArchive\MailArchiveException;
use Frosh\MailArchive\Services\ReplayContextFactory;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopware\Core\Checkout\Cart\Order\OrderConverter;
use Shopware\Core\Checkout\Order\OrderEntity;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\DataAbstractionLayer\EntityCollection;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopware\Core\System\SalesChannel\Context\SalesChannelContextRestorer;
use Shopware\Core\System\SalesChannel\Context\SalesChannelContextServiceInterface;
use Shopware\Core\System\SalesChannel\SalesChannelContext;
use Shopware\Core\Test\Stub\DataAbstractionLayer\StaticEntityRepository;
use Shopware\Core\Framework\Api\Context\AdminApiSource;
use Shopware\Core\PlatformRequest;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\RequestStack;

/**
 * @internal
 */
#[CoversClass(ReplayContextFactory::class)]
class ReplayContextFactoryTest extends TestCase
{
    private const ORDER_ID = '018f8dd0865b7f37a99b37e811b91a02';
    private const CUSTOMER_ID = '018f8dd0865b7f37a99b37e811b91a01';

    public function testDeletedOrderIsReportedAsDataGone(): void
    {
        $converter = $this->createMock(OrderConverter::class);
        $converter->expects($this->never())->method('assembleSalesChannelContext');
        $factory = $this->factory(new StaticEntityRepository([new EntityCollection()]), new StaticEntityRepository([]), $converter);

        $this->expectExceptionObject(MailArchiveException::rerenderDataGone('order', self::ORDER_ID));

        $factory->create(['orderId' => self::ORDER_ID, 'customerId' => self::CUSTOMER_ID], null, null);
    }

    public function testContextOfAnOrderMailComesFromTheOrder(): void
    {
        $order = new OrderEntity();
        $order->setId(self::ORDER_ID);
        $context = Context::createDefaultContext();
        $salesChannelContext = $this->createStub(SalesChannelContext::class);
        $salesChannelContext->method('getContext')->willReturn($context);
        $converter = $this->createMock(OrderConverter::class);
        $converter->expects($this->once())->method('assembleSalesChannelContext')
            ->with($order)->willReturn($salesChannelContext);
        $orders = new StaticEntityRepository([
            static function (Criteria $criteria) use ($order): EntityCollection {
                // the associations OrderConverter reads
                static::assertTrue($criteria->hasAssociation('orderCustomer'));
                static::assertTrue($criteria->hasAssociation('transactions'));
                static::assertTrue($criteria->hasAssociation('deliveries'));

                return new EntityCollection([$order]);
            },
        ]);

        static::assertSame($context, $this->factory($orders, new StaticEntityRepository([]), $converter)->create(['orderId' => self::ORDER_ID], null, null));
    }

    public function testDeletedCustomerIsReportedAsDataGone(): void
    {
        $restorer = $this->createMock(SalesChannelContextRestorer::class);
        $restorer->expects($this->never())->method('restoreByCustomer');
        $customers = new StaticEntityRepository([[]]);
        $factory = $this->factory(new StaticEntityRepository([]), $customers, null, $restorer);

        $this->expectExceptionObject(MailArchiveException::rerenderDataGone('customer', self::CUSTOMER_ID));

        $factory->create(['customerId' => self::CUSTOMER_ID], null, null);
    }

    public function testTheRunningRequestKeepsItsContext(): void
    {
        // SalesChannelContextService::get() writes the new context into the current request. During a re-render
        // from the administration that replaced the admin context, so the new mail lost its trigger "admin".
        $adminContext = new Context(new AdminApiSource('018f8dd0865b7f37a99b37e811b91a99'));
        $request = new Request();
        $request->attributes->set(PlatformRequest::ATTRIBUTE_CONTEXT_OBJECT, $adminContext);
        $request->headers->set(PlatformRequest::HEADER_CONTEXT_TOKEN, 'admin-token');
        $requestStack = new RequestStack();
        $requestStack->push($request);

        $salesChannelContext = $this->createStub(SalesChannelContext::class);
        $salesChannelContext->method('getContext')->willReturn(Context::createDefaultContext());
        $service = $this->createStub(SalesChannelContextServiceInterface::class);
        $service->method('get')->willReturnCallback(static function () use ($request, $salesChannelContext): SalesChannelContext {
            $request->attributes->set(PlatformRequest::ATTRIBUTE_CONTEXT_OBJECT, $salesChannelContext->getContext());
            $request->attributes->set(PlatformRequest::ATTRIBUTE_SALES_CHANNEL_CONTEXT_OBJECT, $salesChannelContext);
            $request->headers->set(PlatformRequest::HEADER_CONTEXT_TOKEN, 'new-token');

            return $salesChannelContext;
        });
        $factory = new ReplayContextFactory(
            new StaticEntityRepository([]),
            new StaticEntityRepository([]),
            $this->createStub(OrderConverter::class),
            $this->createStub(SalesChannelContextRestorer::class),
            $service,
            $requestStack,
        );

        $factory->create(['salesChannelId' => '018f8dd0865b7f37a99b37e811b91a05'], null, null);

        static::assertSame($adminContext, $request->attributes->get(PlatformRequest::ATTRIBUTE_CONTEXT_OBJECT));
        static::assertFalse($request->attributes->has(PlatformRequest::ATTRIBUTE_SALES_CHANNEL_CONTEXT_OBJECT));
        static::assertSame('admin-token', $request->headers->get(PlatformRequest::HEADER_CONTEXT_TOKEN));
    }

    /**
     * @param StaticEntityRepository<EntityCollection<OrderEntity>> $orders
     * @param StaticEntityRepository<EntityCollection<\Shopware\Core\Checkout\Customer\CustomerEntity>> $customers
     */
    private function factory(
        StaticEntityRepository $orders,
        StaticEntityRepository $customers,
        ?OrderConverter $converter = null,
        ?SalesChannelContextRestorer $restorer = null,
    ): ReplayContextFactory {
        return new ReplayContextFactory(
            $orders,
            $customers,
            $converter ?? $this->createStub(OrderConverter::class),
            $restorer ?? $this->createStub(SalesChannelContextRestorer::class),
            $this->createStub(SalesChannelContextServiceInterface::class),
        );
    }
}
