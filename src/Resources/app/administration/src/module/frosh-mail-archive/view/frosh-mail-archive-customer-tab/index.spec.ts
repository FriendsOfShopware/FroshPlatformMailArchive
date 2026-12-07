import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    buildShopwareComponent,
    flushPromises,
    mountShopwareComponent,
} from '@friendsofshopware/vitest-shopware-admin-bridge/test-utils';
import enGB from '../../snippet/en-GB.json';
import './index';
import '../../component/frosh-mail-archive-cell';

const cellComponent = await buildShopwareComponent('frosh-mail-archive-cell');
const customerTab = enGB['frosh-mail-archive'].customerTab;

function createSearch(total = 0) {
    return vi.fn(async () =>
        Object.assign(new Array(total).fill({ id: 'mail' }), { total })
    );
}

async function mountTab(
    email: string | null,
    search: ReturnType<typeof vi.fn> = createSearch(),
    can: (privilege: string) => boolean = () => true
) {
    const wrapper = await mountShopwareComponent(
        'frosh-mail-archive-customer-tab',
        {
            props: { customer: { id: 'customer', email } },
            global: {
                components: { 'frosh-mail-archive-cell': cellComponent },
                provide: {
                    acl: { can },
                    froshMailArchiveService: {},
                    repositoryFactory: { create: () => ({ search }) },
                },
                stubs: {
                    'sw-card': { template: '<div><slot /></div>' },
                    'sw-button': {
                        emits: ['click'],
                        template:
                            '<button @click="$emit(\'click\')"><slot /></button>',
                    },
                    'sw-alert': { template: '<div><slot /></div>' },
                    'sw-entity-listing': {
                        name: 'sw-entity-listing',
                        props: [
                            'columns',
                            'disableDataFetching',
                            'identifier',
                            'showSettings',
                        ],
                        template: '<div />',
                    },
                    'sw-empty-state': true,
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
    return (search.mock.calls as unknown[][]).at(-1)?.[0] as {
        page: number;
        limit: number;
        filters: unknown[];
        sortings: unknown[];
        associations: {
            association: string;
            criteria: { associations: { association: string }[] };
        }[];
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

        expect(wrapper.text()).toContain(customerTab.loadError);
        expect(wrapper.text()).toContain(customerTab.retry);
    });

    it('drops the previous results and shows the error when a later search fails', async () => {
        const search = vi
            .fn()
            .mockResolvedValueOnce(
                Object.assign([{ id: 'mail' }], { total: 1 })
            )
            .mockResolvedValueOnce([])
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
        expect(wrapper.text()).toContain(customerTab.loadError);
    });

    it('searches again and clears the error when the retry button is clicked', async () => {
        const search = vi
            .fn()
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValue(Object.assign([], { total: 0 }));
        const { wrapper } = await mountTab('a@b.de', search);

        await wrapper.find('button').trigger('click');
        await flushPromises();

        expect(search).toHaveBeenCalledTimes(2);
        expect(wrapper.text()).not.toContain(customerTab.loadError);
    });

    it('shows the columns of the main list except the customer, in the same order', async () => {
        const { wrapper } = await mountTab('a@b.de', createSearch(1));

        const columns = wrapper
            .findComponent({ name: 'sw-entity-listing' })
            .props('columns') as { property: string; visible?: boolean }[];
        expect(columns.map((column) => column.property)).toEqual([
            'createdAt',
            'transportState',
            'subject',
            'receiver',
            'sender',
            'cc',
            'bcc',
            'salesChannel',
            'order',
            'flow',
            'mailTemplate',
            'attachments',
            'sendHistory',
            'trigger',
        ]);
        expect(columns.every((column) => column.visible === undefined)).toBe(
            true
        );
    });

    it('stores the column settings under its own identifier', async () => {
        const { wrapper } = await mountTab('a@b.de', createSearch(1));

        const listing = wrapper.findComponent({ name: 'sw-entity-listing' });
        expect(listing.props('identifier')).toBe(
            'frosh-mail-archive-customer-tab'
        );
        expect(listing.props('showSettings')).toBe(true);
    });

    it('loads the records shown in the columns, but not the customer', async () => {
        const { search } = await mountTab('a@b.de');

        const associations = lastCriteria(search).associations;
        expect(
            associations.map((association) => association.association).sort()
        ).toEqual([
            'attachments',
            'flow',
            'mailTemplate',
            'order',
            'salesChannel',
            'triggerUser',
        ]);
        expect(
            associations.find(
                (association) => association.association === 'mailTemplate'
            )?.criteria.associations[0].association
        ).toBe('mailTemplateType');
    });

    it('leaves out the records the user may not read', async () => {
        const { search } = await mountTab(
            'a@b.de',
            createSearch(),
            (privilege) => !['user:read', 'order:read'].includes(privilege)
        );

        expect(
            lastCriteria(search)
                .associations.map((association) => association.association)
                .sort()
        ).toEqual(['attachments', 'flow', 'mailTemplate', 'salesChannel']);
    });

    it('shows the mails without resend markers when the send history fails', async () => {
        const mails = Object.assign([{ id: 'single', sourceMailId: null }], {
            total: 1,
        });
        const search = vi
            .fn()
            .mockResolvedValueOnce(mails)
            .mockRejectedValue(new Error('history'));
        const { wrapper } = await mountTab('a@b.de', search);

        expect(search).toHaveBeenCalledTimes(2);
        expect((wrapper.vm as any).mails).toStrictEqual(mails);
        expect((wrapper.vm as any).loadFailed).toBe(false);
        expect((wrapper.vm as any).isLoading).toBe(false);
        expect((wrapper.vm as any).sendHistories).toEqual({});
    });

    it('loads the send history of the listed mails in one extra request', async () => {
        const search = vi
            .fn()
            .mockResolvedValueOnce(
                Object.assign(
                    [
                        { id: 'resend', sourceMailId: 'original' },
                        { id: 'single', sourceMailId: null },
                    ],
                    { total: 2 }
                )
            )
            .mockResolvedValue([
                { id: 'original', sourceMailId: null },
                { id: 'resend', sourceMailId: 'original' },
            ]);
        const { wrapper } = await mountTab('a@b.de', search);

        expect(search).toHaveBeenCalledTimes(2);
        const criteria = (search.mock.calls[1] as unknown[])[0] as any;
        expect(criteria.limit).toBeNull();
        expect(criteria.filters[0].queries).toEqual([
            { type: 'equalsAny', field: 'id', value: 'original|single' },
            {
                type: 'equalsAny',
                field: 'sourceMailId',
                value: 'original|single',
            },
        ]);
        expect(criteria.includes.frosh_mail_archive).toEqual([
            'id',
            'createdAt',
            'transportState',
            'sourceMailId',
        ]);
        expect(Object.keys((wrapper.vm as any).sendHistories)).toEqual([
            'original',
        ]);
    });

    it('does not ask for send histories when there are no mails', async () => {
        const { search } = await mountTab('a@b.de');

        expect(search).toHaveBeenCalledTimes(1);
    });
});
