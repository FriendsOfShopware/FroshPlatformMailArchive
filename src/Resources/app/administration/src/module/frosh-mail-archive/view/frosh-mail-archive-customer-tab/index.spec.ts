import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    flushPromises,
    mountShopwareComponent,
    setAclRoles,
} from '@friendsofshopware/vitest-shopware-admin-bridge/test-utils';
import enGB from '../../snippet/en-GB.json';
import './index';

const snippets = enGB['frosh-mail-archive'].relatedMails;

function createSearch(total = 0) {
    return vi.fn(async () => ({ total, length: total }));
}

async function mountTab(
    email: string | null,
    search: ReturnType<typeof vi.fn> = createSearch(),
    stubs: Record<string, unknown> = {}
) {
    const wrapper = await mountShopwareComponent(
        'frosh-mail-archive-customer-tab',
        {
            props: { customer: { id: 'customer', email } },
            global: {
                provide: {
                    repositoryFactory: { create: () => ({ search }) },
                },
                stubs: {
                    'sw-card': {
                        template: '<div><slot /><slot name="grid" /></div>',
                    },
                    'sw-card-section': { template: '<div><slot /></div>' },
                    'sw-button': {
                        emits: ['click'],
                        template:
                            '<button @click="$emit(\'click\')"><slot /></button>',
                    },
                    'sw-alert': { template: '<div><slot /></div>' },
                    'sw-entity-listing': {
                        name: 'sw-entity-listing',
                        props: ['columns', 'disableDataFetching'],
                        template: '<div />',
                    },
                    'sw-empty-state': true,
                    'sw-context-menu-item': true,
                    'router-link': true,
                    ...stubs,
                },
            },
        }
    );
    await flushPromises();

    return { wrapper, search };
}

function lastCriteria(search: ReturnType<typeof vi.fn>) {
    return (search.mock.calls as unknown[][]).at(-1)?.[0] as {
        page: number;
        limit: number;
        filters: unknown[];
        sortings: unknown[];
        associations: { association: string }[];
    };
}

function customerFilter(email: string) {
    return [
        {
            type: 'multi',
            operator: 'OR',
            queries: [
                { type: 'equals', field: 'customerId', value: 'customer' },
                { type: 'contains', field: 'receiver', value: email },
            ],
        },
    ];
}

describe('customer mail archive tab', () => {
    beforeEach(() => {
        Shopware.Locale.extend('en-GB', enGB);
    });

    it('finds mails by customer id or by the customer email and shows the newest first', async () => {
        const { search } = await mountTab('a@b.de');

        const criteria = lastCriteria(search);
        expect(criteria.filters).toEqual(customerFilter('"a@b.de"'));
        expect(criteria.sortings).toEqual([
            { field: 'createdAt', order: 'DESC', naturalSorting: false },
        ]);
        expect(criteria.page).toBe(1);
    });

    it('escapes quotes in the email like the stored receiver JSON', async () => {
        const { search } = await mountTab('o"brien@x.de');

        expect(lastCriteria(search).filters).toEqual(
            customerFilter('"o\\"brien@x.de"')
        );
    });

    it('only searches by customer id when the customer has no email', async () => {
        const { search } = await mountTab(null);

        expect(lastCriteria(search).filters).toEqual([
            {
                type: 'multi',
                operator: 'OR',
                queries: [
                    { type: 'equals', field: 'customerId', value: 'customer' },
                ],
            },
        ]);
    });

    it('loads the requested page when the pagination changes', async () => {
        const { wrapper, search } = await mountTab('a@b.de');

        (wrapper.vm as any).onPageChange({ page: 3, limit: 25 });
        await flushPromises();

        const criteria = lastCriteria(search);
        expect(criteria.page).toBe(3);
        expect(criteria.limit).toBe(25);
    });

    it('keeps fetching and sorting out of the listing so a page change sends a single request', async () => {
        const { wrapper } = await mountTab('a@b.de', createSearch(1));

        const listing = wrapper.findComponent({ name: 'sw-entity-listing' });
        expect(listing.props('disableDataFetching')).toBe(true);
        expect(
            (listing.props('columns') as { sortable: boolean }[]).every(
                (column) => column.sortable === false
            )
        ).toBe(true);
    });

    it('loads the flow that sent each mail and its order', async () => {
        const { search } = await mountTab('a@b.de');

        expect(
            lastCriteria(search).associations.map(
                ({ association }) => association
            )
        ).toEqual(['flow', 'order', 'sourceMail']);
    });

    it('shows the order before the flow', async () => {
        const { wrapper } = await mountTab('a@b.de', createSearch(1));

        expect(
            (
                wrapper
                    .findComponent({ name: 'sw-entity-listing' })
                    .props('columns') as { property: string }[]
            ).map(({ property }) => property)
        ).toEqual(['createdAt', 'subject', 'transportState', 'order', 'flow']);
    });

    it('leaves out the order for users who may not read orders', async () => {
        setAclRoles(['frosh_mail_archive:read', 'flow:read']);
        const { wrapper, search } = await mountTab('a@b.de', createSearch(1));

        expect(
            lastCriteria(search).associations.map(
                ({ association }) => association
            )
        ).toEqual(['flow']);
        expect(
            (
                wrapper
                    .findComponent({ name: 'sw-entity-listing' })
                    .props('columns') as { property: string }[]
            ).map(({ property }) => property)
        ).not.toContain('order');
    });

    it('links the order of a mail, or for a resent mail the order of the mail it was resent from', async () => {
        const mails = Object.assign(
            [
                { id: 'sent', order: { id: 'first', orderNumber: '10001' } },
                {
                    id: 'resent',
                    order: null,
                    sourceMail: {
                        order: { id: 'second', orderNumber: '10002' },
                    },
                },
                { id: 'no-order', order: null, sourceMail: null },
            ],
            { total: 3 }
        );
        const { wrapper } = await mountTab(
            'a@b.de',
            vi.fn(async () => mails),
            {
                'sw-entity-listing': {
                    props: ['items', 'columns'],
                    template: `
                        <div>
                            <div v-for="item in items" :key="item.id" class="order-cell">
                                <slot
                                    name="column-order"
                                    :item="item"
                                    :column="columns.find((column) => column.property === 'order')"
                                />
                            </div>
                        </div>`,
                },
                'router-link': {
                    name: 'router-link',
                    props: ['to'],
                    template: '<a><slot /></a>',
                },
            }
        );

        const links = wrapper
            .findAll('.order-cell')
            .map((cell) => cell.findComponent({ name: 'router-link' }));
        expect(links[0].props('to')).toEqual({
            name: 'sw.order.detail',
            params: { id: 'first' },
        });
        expect(links[1].text()).toBe('10002');
        expect(links[2].exists()).toBe(false);
    });

    it('leaves out the flow for users who may not read flows', async () => {
        setAclRoles(['frosh_mail_archive:read']);
        const { wrapper, search } = await mountTab('a@b.de', createSearch(1));

        expect(lastCriteria(search).associations).toEqual([]);
        expect(
            (
                wrapper
                    .findComponent({ name: 'sw-entity-listing' })
                    .props('columns') as { property: string }[]
            ).map(({ property }) => property)
        ).toEqual(['createdAt', 'subject', 'transportState']);
    });

    it('links the flow that sent a mail and leaves the cell empty for mails without one', async () => {
        const mails = Object.assign(
            [
                {
                    id: 'sent-by-flow',
                    flowId: 'flow',
                    flow: { name: 'Order placed' },
                },
                { id: 'sent-manually', flowId: null, flow: null },
            ],
            { total: 2 }
        );
        const { wrapper } = await mountTab(
            'a@b.de',
            vi.fn(async () => mails),
            {
                'sw-entity-listing': {
                    props: ['items', 'columns'],
                    template: `
                        <div>
                            <div v-for="item in items" :key="item.id" class="flow-cell">
                                <slot
                                    name="column-flow"
                                    :item="item"
                                    :column="columns.find((column) => column.property === 'flow')"
                                />
                            </div>
                        </div>`,
                },
                'router-link': {
                    name: 'router-link',
                    props: ['to'],
                    template: '<a><slot /></a>',
                },
            }
        );

        const [sentByFlow, sentManually] = wrapper.findAll('.flow-cell');
        const link = sentByFlow.findComponent({ name: 'router-link' });
        expect(link.text()).toBe('Order placed');
        expect(link.props('to')).toEqual({
            name: 'sw.flow.detail',
            params: { id: 'flow' },
        });
        expect(sentManually.text()).toBe('');
        expect(
            sentManually.findComponent({ name: 'router-link' }).exists()
        ).toBe(false);
    });

    it('starts at the first page again when the customer email changes', async () => {
        const { wrapper, search } = await mountTab('a@b.de');
        (wrapper.vm as any).onPageChange({ page: 3, limit: 10 });
        await flushPromises();

        await wrapper.setProps({
            customer: { id: 'customer', email: 'c@d.de' },
        });
        await flushPromises();

        const criteria = lastCriteria(search);
        expect(criteria.page).toBe(1);
        expect(criteria.filters).toEqual(customerFilter('"c@d.de"'));
    });

    it('reloads when another customer with the same email is opened', async () => {
        const { wrapper, search } = await mountTab('a@b.de');
        const callsBefore = search.mock.calls.length;

        await wrapper.setProps({
            customer: { id: 'other', email: 'a@b.de' },
        });
        await flushPromises();

        expect(search.mock.calls.length).toBe(callsBefore + 1);
        expect(lastCriteria(search).filters).toEqual([
            {
                type: 'multi',
                operator: 'OR',
                queries: [
                    { type: 'equals', field: 'customerId', value: 'other' },
                    { type: 'contains', field: 'receiver', value: '"a@b.de"' },
                ],
            },
        ]);
    });

    it('shows an error instead of an empty card when the first search fails', async () => {
        const search = vi.fn().mockRejectedValue(new Error('offline'));
        const { wrapper } = await mountTab('a@b.de', search);

        expect(wrapper.text()).toContain(snippets.loadError);
        expect(wrapper.text()).toContain(snippets.retry);
    });

    it('drops the previous results and shows the error when a later search fails', async () => {
        const search = vi
            .fn()
            .mockResolvedValueOnce({ total: 1, length: 1 })
            .mockRejectedValue(new Error('offline'));
        const { wrapper } = await mountTab('a@b.de', search);
        expect(
            wrapper.findComponent({ name: 'sw-entity-listing' }).exists()
        ).toBe(true);

        (wrapper.vm as any).onPageChange({ page: 2, limit: 10 });
        await flushPromises();

        expect(
            wrapper.findComponent({ name: 'sw-entity-listing' }).exists()
        ).toBe(false);
        expect(wrapper.text()).toContain(snippets.loadError);
    });

    it('searches again and clears the error when the retry button is clicked', async () => {
        const search = vi
            .fn()
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValue({ total: 0, length: 0 });
        const { wrapper } = await mountTab('a@b.de', search);

        await wrapper.find('button').trigger('click');
        await flushPromises();

        expect(search).toHaveBeenCalledTimes(2);
        expect(wrapper.text()).not.toContain(snippets.loadError);
    });
});
