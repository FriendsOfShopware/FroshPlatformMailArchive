import { beforeAll, describe, expect, it } from 'vitest';
import { buildShopwareComponent } from '@friendsofshopware/vitest-shopware-admin-bridge/test-utils';
import './index';

type OrderDetail = {
    template: string;
    computed: Record<string, (this: unknown) => unknown>;
};

describe('order detail extension', () => {
    let orderDetail: OrderDetail;

    beforeAll(async () => {
        orderDetail = (await buildShopwareComponent(
            'sw-order-detail'
        )) as unknown as OrderDetail;
    });

    it('adds the mail archive tab to the tabs of the order detail', () => {
        const tabs =
            orderDetail.template.match(/<sw-tabs\s[\s\S]*?<\/sw-tabs>/)?.[0] ??
            '';

        expect(tabs).toContain('class="frosh-mail-archive-order-tab__tab"');
        expect(tabs).toContain(':route="mailArchiveRoute"');
    });

    it('links the tab to the mail archive view of the opened order', () => {
        expect(
            orderDetail.computed.mailArchiveRoute.call({ orderId: 'order' })
        ).toEqual({
            name: 'sw.order.detail.mailArchive',
            params: { id: 'order' },
        });
    });

    it('shows the tab only to users who may read the mail archive', () => {
        const withPrivileges = (...privileges: string[]) => ({
            acl: { can: (privilege: string) => privileges.includes(privilege) },
        });

        expect(
            orderDetail.computed.showMailArchiveTab.call(
                withPrivileges('order.viewer', 'frosh_mail_archive:read')
            )
        ).toBe(true);
        expect(
            orderDetail.computed.showMailArchiveTab.call(
                withPrivileges('order.viewer')
            )
        ).toBe(false);
    });
});
