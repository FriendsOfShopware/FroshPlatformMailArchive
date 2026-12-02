import { describe, expect, it, vi } from 'vitest';
import {
    flushPromises,
    mountShopwareComponent,
} from '@friendsofshopware/vitest-shopware-admin-bridge/test-utils';
import './index';

const item = {
    id: 'mail',
    createdAt: '2026-10-23T10:00:00+00:00',
    transportState: 'sent',
    sender: { 'shop@example.com': 'Shop' },
    receiver: {
        'to@example.com': 'Recipient',
        'b@example.com': 'b@example.com',
    },
    cc: null,
    customerId: 'customer-id',
    customer: {
        customerNumber: '10001',
        firstName: 'Anna',
        lastName: 'Example',
    },
    salesChannel: { name: 'Fallback', translated: { name: 'Storefront' } },
    orderId: 'order-id',
    order: { orderNumber: '20001' },
    attachments: [
        { id: 'a1', fileName: 'invoice.pdf', fileSize: 2048 },
        { id: 'a2', fileName: 'terms.pdf', fileSize: -1 },
    ],
    sourceMailId: null,
    triggerType: 'admin',
    triggerUser: { firstName: 'Anna', lastName: 'Admin' },
};

async function mountCell(
    property: string,
    row: Record<string, unknown> = item,
    sendHistories: Record<string, unknown[]> = {}
) {
    const downloadAttachment = vi.fn();
    const directive = vi.fn();
    const wrapper = await mountShopwareComponent('frosh-mail-archive-cell', {
        props: { property, item: row, sendHistories },
        global: {
            provide: { froshMailArchiveService: { downloadAttachment } },
            // Snippet keys as text; Shopware 6.6 warns about keys without loaded snippets
            mocks: { $t: (key: string) => key },
            directives: { tooltip: { mounted: directive, updated: directive } },
            stubs: {
                'router-link': {
                    props: ['to'],
                    template:
                        '<a :data-route="to.name" :data-id="to.params.id"><slot /></a>',
                },
            },
        },
    });
    await flushPromises();

    return { wrapper, downloadAttachment, directive };
}

describe('mail archive cell', () => {
    it('formats addresses and shows a dash when there are none', async () => {
        expect((await mountCell('receiver')).wrapper.text()).toBe(
            'Recipient <to@example.com>, b@example.com'
        );
        expect((await mountCell('cc')).wrapper.text()).toBe('-');
    });

    it('links the customer and the order', async () => {
        const customer = (await mountCell('customer')).wrapper.find('a');
        expect(customer.attributes('data-route')).toBe('sw.customer.detail');
        expect(customer.attributes('data-id')).toBe('customer-id');
        expect(customer.text().replace(/\s+/g, ' ')).toBe(
            '10001 - Anna Example'
        );

        const order = (await mountCell('order')).wrapper.find('a');
        expect(order.attributes('data-route')).toBe('sw.order.detail');
        expect(order.text()).toBe('20001');
        expect(
            (await mountCell('flow', { ...item, flow: null })).wrapper.text()
        ).toBe('-');
    });

    it('shows the translated sales channel name', async () => {
        expect((await mountCell('salesChannel')).wrapper.text()).toBe(
            'Storefront'
        );
    });

    it('lists attachments with their size and downloads one on click', async () => {
        const { wrapper, downloadAttachment } = await mountCell('attachments');

        expect(wrapper.text().replace(/\s+/g, ' ')).toBe(
            'invoice.pdf (2.0 KiB), terms.pdf (frosh-mail-archive.detail.attachments.size-unknown)'
        );
        await wrapper.findAll('a')[1].trigger('click');
        expect(downloadAttachment).toHaveBeenCalledWith('a2');
    });

    it('shows the trigger with the user of the administration', async () => {
        expect((await mountCell('trigger')).wrapper.text()).toBe(
            'frosh-mail-archive.trigger.type.admin · Anna Admin'
        );
        expect(
            (
                await mountCell('trigger', { ...item, triggerType: null })
            ).wrapper.text()
        ).toBe('-');
    });

    it('shows the position in the send history, with failed attempts', async () => {
        const failedResend = {
            id: 'resend',
            sourceMailId: 'mail',
            createdAt: '2026-10-23T11:00:00+00:00',
            transportState: 'failed',
        };
        const { wrapper } = await mountCell('sendHistory', item, {
            mail: [item, failedResend],
        });

        expect(wrapper.text()).toContain(
            'frosh-mail-archive.list.sendHistory.attempt'
        );
        expect(wrapper.text()).toContain(
            'frosh-mail-archive.list.sendHistory.failed'
        );
    });

    it('escapes the tooltip because the admin renders it as HTML', async () => {
        const { wrapper } = await mountCell('sendHistory', {
            ...item,
            transportState: '<b>x</b>',
        });

        const tooltip = (wrapper.vm as any).sendHistoryTooltip(
            (wrapper.vm as any).sendHistory({
                ...item,
                transportState: '<b>x</b>',
            })
        );
        expect(tooltip).not.toContain('<b>');
        expect(tooltip).toContain('&#60;b&#62;');
    });
});
