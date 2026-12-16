import { beforeAll, describe, expect, it, vi } from 'vitest';
import { mockShopwareService } from '@friendsofshopware/vitest-shopware-admin-bridge/test-utils';

type Route = { name: string; children: Record<string, unknown>[] };

describe('mail archive module', () => {
    let routeMiddleware: (next: (route: Route) => void, route: Route) => void;

    beforeAll(async () => {
        mockShopwareService('privileges', {
            addPrivilegeMappingEntry: vi.fn(),
        });
        await import('./index.js');

        routeMiddleware = (Shopware.Module.getModuleRegistry() as any).get(
            'frosh-mail-archive'
        ).manifest.routeMiddleware;
    });

    it.each([
        {
            detail: 'sw.customer.detail',
            component: 'frosh-mail-archive-customer-tab',
            path: '/sw/customer/detail/:id/mailArchive',
            parentPath: 'sw.customer.index',
        },
        {
            detail: 'sw.order.detail',
            component: 'frosh-mail-archive-order-tab',
            path: '/sw/order/detail/:id/mailArchive',
            parentPath: 'sw.order.index',
        },
    ])(
        'adds the mail archive view to the routes of $detail',
        ({ detail, component, path, parentPath }) => {
            const route: Route = { name: detail, children: [] };
            const next = vi.fn();

            routeMiddleware(next, route);

            expect(route.children).toEqual([
                {
                    name: `${detail}.mailArchive`,
                    component,
                    path,
                    meta: {
                        parentPath,
                        privilege: 'frosh_mail_archive:read',
                    },
                },
            ]);
            expect(next).toHaveBeenCalledWith(route);
        }
    );

    it('leaves the routes of other pages as they are', () => {
        const route: Route = { name: 'sw.product.detail', children: [] };
        const next = vi.fn();

        routeMiddleware(next, route);

        expect(route.children).toEqual([]);
        expect(next).toHaveBeenCalledWith(route);
    });
});
