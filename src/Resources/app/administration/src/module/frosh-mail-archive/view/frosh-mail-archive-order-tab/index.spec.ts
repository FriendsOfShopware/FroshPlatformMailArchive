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
    search: ReturnType<typeof vi.fn> = createSearch(),
    attrs: Record<string, unknown> = {},
    stubs: Record<string, unknown> = {},
    resendMail: ReturnType<typeof vi.fn> = vi.fn(async () => {})
) {
    const wrapper = await mountShopwareComponent(
        'frosh-mail-archive-order-tab',
        {
            props: { orderId: 'order' },
            attrs,
            global: {
                provide: {
                    repositoryFactory: { create: () => ({ search }) },
                    froshMailArchiveService: { resendMail },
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
                        props: ['columns'],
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

    return { wrapper, search, resendMail };
}

function mailsOf(...items: Record<string, unknown>[]) {
    return vi.fn(async () => Object.assign(items, { total: items.length }));
}

const listingStub = {
    'sw-entity-listing': {
        props: ['items', 'columns'],
        template: `
            <div>
                <div v-for="item in items" :key="item.id" class="row">
                    <div
                        v-for="column in columns"
                        :key="column.property"
                        :class="'cell-' + column.property"
                    >
                        <slot :name="'column-' + column.property" :item="item" :column="column" />
                    </div>
                    <slot name="detail-action" :item="item" />
                </div>
            </div>`,
    },
    'sw-context-menu-item': {
        emits: ['click'],
        template:
            '<button class="menu-item" @click="$emit(\'click\')"><slot /></button>',
    },
};

function lastCriteria(search: ReturnType<typeof vi.fn>) {
    return search.mock.calls.at(-1)?.[0] as InstanceType<
        typeof Shopware.Data.Criteria
    >;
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

    /** @characterization */
    it('lists the mails without loading or showing the current order again', async () => {
        const { wrapper, search } = await mountTab(createSearch(2));

        const listing = wrapper.findComponent({ name: 'sw-entity-listing' });
        const columns = listing.props('columns') as { property: string }[];
        expect(columns.map(({ property }) => property)).not.toContain('order');
        expect(lastCriteria(search).parse().associations).toEqual({
            flow: expect.any(Object),
        });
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

    it('offers to resend a mail only to users who may resend', async () => {
        setAclRoles(['frosh_mail_archive:read']);
        const { wrapper: viewer } = await mountTab(
            mailsOf({ id: 'mail' }),
            {},
            listingStub
        );
        setAclRoles(['frosh_mail_archive:read', 'frosh_mail_archive:resend']);
        const { wrapper: editor } = await mountTab(
            mailsOf({ id: 'mail' }),
            {},
            listingStub
        );

        expect(viewer.text()).not.toContain('Resend mail');
        expect(editor.text()).toContain('Resend mail');
    });

    it('resends a mail and lists the mails again', async () => {
        const search = mailsOf({ id: 'mail' });
        const { wrapper, resendMail } = await mountTab(search, {}, listingStub);
        const searches = search.mock.calls.length;

        await wrapper.findAll('.menu-item').at(1)!.trigger('click');
        await flushPromises();

        expect(resendMail).toHaveBeenCalledWith('mail');
        expect(search.mock.calls.length).toBe(searches + 1);
    });

    it('lists the mails again when the resend fails', async () => {
        const search = mailsOf({ id: 'mail' });
        const resendMail = vi.fn().mockRejectedValue(new Error('offline'));
        const { wrapper } = await mountTab(search, {}, listingStub, resendMail);
        const searches = search.mock.calls.length;

        await wrapper.findAll('.menu-item').at(1)!.trigger('click');
        await flushPromises();

        expect(search.mock.calls.length).toBe(searches + 1);
    });
});
