import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    flushPromises,
    mountShopwareComponent,
} from '@friendsofshopware/vitest-shopware-admin-bridge/test-utils';
import enGB from '../../snippet/en-GB.json';
import './index';

const snippets = enGB['frosh-mail-archive'].relatedMails;

function createSearch(total = 0) {
    return vi.fn(async () => ({ total, length: total }));
}

function orderFilter(orderId: string) {
    return [
        {
            type: 'multi',
            operator: 'OR',
            queries: [
                { type: 'equals', field: 'orderId', value: orderId },
                { type: 'equals', field: 'sourceMail.orderId', value: orderId },
            ],
        },
    ];
}

async function mountTab(
    search: ReturnType<typeof vi.fn> = createSearch(),
    attrs: Record<string, unknown> = {}
) {
    const wrapper = await mountShopwareComponent(
        'frosh-mail-archive-order-tab',
        {
            props: { orderId: 'order' },
            attrs,
            global: {
                provide: {
                    repositoryFactory: { create: () => ({ search }) },
                    froshMailArchiveService: { resendMail: vi.fn() },
                },
                stubs: {
                    'frosh-mail-archive-recipients': true,
                    'sw-card': {
                        name: 'sw-card',
                        props: ['title', 'isLoading'],
                        template:
                            '<div><slot name="toolbar" /><slot /><slot name="grid" /></div>',
                    },
                    'sw-card-section': { template: '<div><slot /></div>' },
                    'sw-button': {
                        name: 'sw-button',
                        props: ['routerLink'],
                        template: '<button><slot /></button>',
                    },
                    'sw-alert': { template: '<div><slot /></div>' },
                    'sw-entity-listing': {
                        name: 'sw-entity-listing',
                        props: ['columns'],
                        template: '<div />',
                    },
                    'sw-empty-state': {
                        props: ['title'],
                        template: '<div>{{ title }}</div>',
                    },
                    'sw-context-menu-item': true,
                    'router-link': true,
                },
            },
        }
    );
    await flushPromises();

    return { wrapper, search };
}

function lastCriteria(search: ReturnType<typeof vi.fn>) {
    return search.mock.calls.at(-1)?.[0] as InstanceType<
        typeof Shopware.Data.Criteria
    >;
}

describe('order mail archive tab', () => {
    beforeEach(() => {
        Shopware.Locale.extend('en-GB', enGB);
    });

    it('finds original and resent mails for the order, newest first', async () => {
        const { search } = await mountTab();

        const criteria = lastCriteria(search);
        expect(criteria.filters).toEqual(orderFilter('order'));
        expect(criteria.sortings).toEqual([
            { field: 'createdAt', order: 'DESC', naturalSorting: false },
        ]);
        expect(criteria.page).toBe(1);
    });

    /** @characterization */
    it('lists the mails without loading or showing the current order again', async () => {
        const { wrapper, search } = await mountTab(createSearch(2));

        const listing = wrapper.findComponent({ name: 'sw-entity-listing' });
        const columns = listing.props('columns') as { property: string }[];
        expect(columns.map(({ property }) => property)).not.toContain('order');
        expect(lastCriteria(search).parse().associations).toEqual({
            flow: expect.any(Object),
        });
        expect(wrapper.text()).not.toContain(snippets.emptyOrder);
    });

    it('says that the order has no archived mails', async () => {
        const { wrapper } = await mountTab();

        expect(wrapper.findComponent({ name: 'sw-card' }).props('title')).toBe(
            snippets.title
        );
        expect(wrapper.text()).toContain(snippets.emptyOrder);
    });

    it('starts at the first page again when another order is opened', async () => {
        const { wrapper, search } = await mountTab(createSearch(30));
        (wrapper.vm as any).onPageChange({ page: 3, limit: 10 });
        await flushPromises();
        expect(lastCriteria(search).page).toBe(3);

        await wrapper.setProps({ orderId: 'other' });
        await flushPromises();

        const criteria = lastCriteria(search);
        expect(criteria.page).toBe(1);
        expect(criteria.filters).toEqual(orderFilter('other'));
    });

    it('opens the full archive without narrowing it down', async () => {
        const { wrapper } = await mountTab();

        expect(
            wrapper.findComponent({ name: 'sw-button' }).props('routerLink')
        ).toEqual({ name: 'frosh.mail.archive.list' });
    });

    it('keeps what the order detail hands to its views off the card', async () => {
        const { wrapper } = await mountTab(createSearch(), {
            'is-loading': true,
            'is-editing': true,
            onSaveEdits: vi.fn(),
        });

        const card = wrapper.findComponent({ name: 'sw-card' });
        expect(card.props('isLoading')).toBe(false);
        expect(card.attributes()).not.toHaveProperty('is-editing');
    });
});
