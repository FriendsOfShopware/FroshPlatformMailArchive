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
                    froshMailArchiveService: { resendMail: vi.fn() },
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
                    'sw-empty-state': {
                        props: ['title'],
                        template: '<div>{{ title }}</div>',
                    },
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

async function renderColumn(
    property: 'order' | 'flow',
    mails: Record<string, unknown>[]
) {
    const search = vi.fn(async () =>
        Object.assign(mails, { total: mails.length })
    );
    const { wrapper } = await mountTab('a@b.de', search, {
        'sw-entity-listing': {
            props: ['items', 'columns'],
            template: `
                <div>
                    <div v-for="item in items" :key="item.id" class="cell">
                        <slot
                            name="column-${property}"
                            :item="item"
                            :column="columns.find((column) => column.property === '${property}')"
                        />
                    </div>
                </div>`,
        },
        'router-link': {
            name: 'router-link',
            props: ['to'],
            template: '<a><slot /></a>',
        },
    });

    return wrapper.findAll('.cell');
}

function lastCriteria(search: ReturnType<typeof vi.fn>) {
    return search.mock.calls.at(-1)?.[0] as InstanceType<
        typeof Shopware.Data.Criteria
    >;
}

function customerFilter(email: string) {
    return [
        {
            type: 'multi',
            operator: 'OR',
            queries: [
                { type: 'equals', field: 'customerId', value: 'customer' },
                {
                    type: 'equals',
                    field: 'sourceMail.customerId',
                    value: 'customer',
                },
                { type: 'contains', field: 'receiver', value: email },
            ],
        },
    ];
}

describe('customer mail archive tab', () => {
    beforeEach(() => {
        Shopware.Locale.extend('en-GB', enGB);
    });

    it('finds mails by customer id, by the customer id of the mail they were resent from or by the customer email and shows the newest first', async () => {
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
                    {
                        type: 'equals',
                        field: 'sourceMail.customerId',
                        value: 'customer',
                    },
                ],
            },
        ]);
    });

    it('says that the customer has no archived mails', async () => {
        const { wrapper } = await mountTab('a@b.de');

        expect(wrapper.text()).toContain(snippets.emptyCustomer);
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

    const orderAssociations = {
        order: expect.any(Object),
        sourceMail: expect.objectContaining({
            associations: { order: expect.any(Object) },
        }),
    };

    /**
     * @behavior
     * @see https://github.com/FriendsOfShopware/FroshPlatformMailArchive/pull/188#discussion_r4948218027
     * @seeException The permission rules and review belong to this plugin.
     */
    it.each([
        {
            permissions: ['order:read', 'flow:read'],
            associations: { ...orderAssociations, flow: expect.any(Object) },
            columns: ['order', 'flow'],
        },
        {
            permissions: ['order:read'],
            associations: orderAssociations,
            columns: ['order'],
        },
        {
            permissions: ['flow:read'],
            associations: { flow: expect.any(Object) },
            columns: ['flow'],
        },
        { permissions: [], associations: {}, columns: [] },
    ])(
        'loads and shows only the allowed relations with $permissions',
        async ({ permissions, associations, columns }) => {
            setAclRoles(['frosh_mail_archive:read', ...permissions]);
            const { wrapper, search } = await mountTab(
                'a@b.de',
                createSearch(1)
            );

            expect(lastCriteria(search).parse().associations ?? {}).toEqual(
                associations
            );
            const listing = wrapper.findComponent({
                name: 'sw-entity-listing',
            });
            const actual = listing.props('columns') as { property: string }[];
            expect(actual.map(({ property }) => property)).toEqual([
                'createdAt',
                'subject',
                'transportState',
                ...columns,
            ]);
        }
    );

    /** @characterization */
    it('links each order number and falls back to the original order for resends', async () => {
        setAclRoles(['frosh_mail_archive:read', 'order:read', 'order.viewer']);
        const [sent, resent, unrelated] = await renderColumn('order', [
            { id: 'sent', order: { id: 'first', orderNumber: '10001' } },
            {
                id: 'resent',
                order: null,
                sourceMail: { order: { id: 'second', orderNumber: '10002' } },
            },
            { id: 'no-order', order: null, sourceMail: null },
        ]);

        const directLink = sent.findComponent({ name: 'router-link' });
        expect(directLink.text()).toBe('10001');
        expect(directLink.props('to')).toEqual({
            name: 'sw.order.detail',
            params: { id: 'first' },
        });

        const sourceLink = resent.findComponent({ name: 'router-link' });
        expect(sourceLink.text()).toBe('10002');
        expect(sourceLink.props('to')).toEqual({
            name: 'sw.order.detail',
            params: { id: 'second' },
        });

        expect(unrelated.text()).toBe('');
        expect(unrelated.findComponent({ name: 'router-link' }).exists()).toBe(
            false
        );
    });

    /**
     * The customer viewer role includes order:read, but the detail route requires order.viewer.
     * @regression
     * @see https://github.com/FriendsOfShopware/FroshPlatformMailArchive/pull/188
     * @seeException This regression is specific to the plugin's customer tab.
     */
    it('shows order numbers as text when the order detail is inaccessible', async () => {
        setAclRoles([
            'frosh_mail_archive:read',
            'customer.viewer',
            'order:read',
        ]);
        const order = { id: 'first', orderNumber: '10001' };
        const cells = await renderColumn('order', [
            { id: 'sent', order },
            { id: 'resent', order: null, sourceMail: { order } },
        ]);

        expect(cells).toHaveLength(2);
        for (const cell of cells) {
            expect(cell.text()).toBe('10001');
            expect(cell.findComponent({ name: 'router-link' }).exists()).toBe(
                false
            );
        }
    });

    it('links the flow that sent a mail and leaves the cell empty for mails without one', async () => {
        const [sentByFlow, sentManually] = await renderColumn('flow', [
            {
                id: 'sent-by-flow',
                flowId: 'flow',
                flow: { name: 'Order placed' },
            },
            { id: 'sent-manually', flowId: null, flow: null },
        ]);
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
                    {
                        type: 'equals',
                        field: 'sourceMail.customerId',
                        value: 'other',
                    },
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
