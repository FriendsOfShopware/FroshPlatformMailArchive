import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    flushPromises,
    mountShopwareComponent,
} from '@friendsofshopware/vitest-shopware-admin-bridge/test-utils';
import enGB from '../../snippet/en-GB.json';
import './index';

const snippets = enGB['frosh-mail-archive'].relatedMails;

function createSearch(total = 0) {
    return vi.fn(async () =>
        Object.assign(new Array(total).fill({ id: 'mail' }), { total })
    );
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
                    acl: { can: () => true },
                    repositoryFactory: { create: () => ({ search }) },
                },
                stubs: {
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
                        props: ['columns', 'identifier', 'showSettings'],
                        template: '<div />',
                    },
                    'sw-empty-state': {
                        props: ['title'],
                        template: '<div>{{ title }}</div>',
                    },
                    'sw-context-menu-item': true,
                    'frosh-mail-archive-cell': true,
                    'router-link': true,
                },
            },
        }
    );
    await flushPromises();

    return { wrapper, search };
}

// The send history of the listed mails comes in an extra request, which sets `includes`
function lastCriteria(search: ReturnType<typeof vi.fn>) {
    return (search.mock.calls as unknown[][])
        .map(([criteria]) => criteria as { includes?: unknown })
        .filter((criteria) => !criteria.includes)
        .at(-1) as {
        page: number;
        filters: unknown[];
        sortings: unknown[];
        associations: { association: string }[];
    };
}

describe('order mail archive tab', () => {
    beforeEach(() => {
        Shopware.Locale.extend('en-GB', enGB);
    });

    it('finds the mails that belong to the order and shows the newest first', async () => {
        const { search } = await mountTab();

        const criteria = lastCriteria(search);
        expect(criteria.filters).toEqual([
            { type: 'equals', field: 'orderId', value: 'order' },
        ]);
        expect(criteria.sortings).toEqual([
            { field: 'createdAt', order: 'DESC', naturalSorting: false },
        ]);
        expect(criteria.page).toBe(1);
    });

    it('lists the mails of the order', async () => {
        const { wrapper } = await mountTab(createSearch(2));

        expect(
            wrapper.findComponent({ name: 'sw-entity-listing' }).exists()
        ).toBe(true);
        expect(wrapper.text()).not.toContain(snippets.empty);
    });

    it('says that the order has no archived mails', async () => {
        const { wrapper } = await mountTab();

        expect(wrapper.findComponent({ name: 'sw-card' }).props('title')).toBe(
            snippets.title
        );
        expect(wrapper.text()).toContain(snippets.empty);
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
        expect(criteria.filters).toEqual([
            { type: 'equals', field: 'orderId', value: 'other' },
        ]);
    });

    it('shows the columns of the main list except the order, with its own column settings', async () => {
        const { wrapper } = await mountTab(createSearch(1));

        const listing = wrapper.findComponent({ name: 'sw-entity-listing' });
        const properties = (
            listing.props('columns') as { property: string }[]
        ).map((column) => column.property);
        expect(properties).not.toContain('order');
        expect(properties).toContain('customer');
        expect(properties).toContain('flow');
        expect(listing.props('identifier')).toBe(
            'frosh-mail-archive-order-tab'
        );
        expect(listing.props('showSettings')).toBe(true);
    });

    it('loads the records shown in the columns, but not the order', async () => {
        const { search } = await mountTab();

        const associations = lastCriteria(search).associations.map(
            ({ association }) => association
        );
        expect(associations).not.toContain('order');
        expect(associations).toContain('customer');
        expect(associations).toContain('flow');
    });

    it('keeps the mails of the newer order when the search of the older one answers last', async () => {
        let answerOlder: (mails: unknown) => void = () => {};
        const newerMails = Object.assign([{ id: 'newer' }], { total: 1 });
        const search = vi
            .fn()
            .mockImplementationOnce(
                () => new Promise((resolve) => (answerOlder = resolve))
            )
            .mockResolvedValue(newerMails);
        const { wrapper } = await mountTab(search);

        await wrapper.setProps({ orderId: 'other' });
        await flushPromises();
        answerOlder(Object.assign([{ id: 'older' }], { total: 1 }));
        await flushPromises();

        expect([...(wrapper.vm as any).mails].map(({ id }) => id)).toEqual([
            'newer',
        ]);
        expect((wrapper.vm as any).isLoading).toBe(false);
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
