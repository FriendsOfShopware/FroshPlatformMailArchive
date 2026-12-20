import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    flushPromises,
    mountShopwareComponent,
    setAclRoles,
} from '@friendsofshopware/vitest-shopware-admin-bridge/test-utils';
import enGB from '../../snippet/en-GB.json';
import '../frosh-mail-archive-customer-tab';
import '../frosh-mail-archive-order-tab';

const archive = enGB['frosh-mail-archive'];
const resendAction = '.frosh-mail-archive-tab-base__resend-action';

async function mountActions(component: string, props: Record<string, unknown>) {
    const items = Object.assign(
        [
            { id: 'first', receiver: { 'first@example.com': '' } },
            { id: 'second', receiver: { 'original@example.com': 'Customer' } },
        ],
        { total: 2 }
    );
    const search = vi.fn().mockResolvedValue(items);
    const resendMail = vi.fn().mockResolvedValue(undefined);
    const wrapper = await mountShopwareComponent(component, {
        props,
        global: {
            provide: {
                repositoryFactory: { create: () => ({ search }) },
                froshMailArchiveService: { resendMail },
            },
            stubs: {
                'frosh-mail-archive-recipients': true,
                'sw-card': {
                    template: '<div><slot name="grid" /></div>',
                },
                'sw-entity-listing': {
                    name: 'sw-entity-listing',
                    emits: ['page-change'],
                    props: ['items'],
                    template: `
                        <div>
                            <div v-for="item in items" :key="item.id" :data-id="item.id">
                                <slot name="detail-action" :item="item" />
                            </div>
                        </div>`,
                },
                'sw-context-menu-item': {
                    props: ['disabled'],
                    template: '<button :disabled="disabled"><slot /></button>',
                },
                'sw-card-section': true,
                'sw-alert': true,
                'sw-button': true,
                'sw-empty-state': true,
                'router-link': true,
            },
        },
    });
    await flushPromises();

    const notify = vi.spyOn(
        wrapper.vm as typeof wrapper.vm & {
            createNotification(config: unknown): void;
        },
        'createNotification'
    );
    return { wrapper, items, search, resendMail, notify };
}

/**
 * @behavior
 * @see https://github.com/FriendsOfShopware/FroshPlatformMailArchive/pull/186
 * @seeException This plugin defines resend behavior in its own pull request.
 */
describe.each([
    {
        component: 'frosh-mail-archive-customer-tab',
        props: { customer: { id: 'customer', email: 'a@b.de' } },
    },
    { component: 'frosh-mail-archive-order-tab', props: { orderId: 'order' } },
])('$component row actions', ({ component, props }) => {
    beforeEach(() => {
        // Shopware 6.6 translates the default notification titles before applying ours.
        Shopware.Locale.extend('en-GB', {
            ...enGB,
            global: { default: { success: 'Success', error: 'Error' } },
        });
        setAclRoles(['frosh_mail_archive:read', 'frosh_mail_archive:resend']);
    });

    /** @behavior */
    it('keeps Show but hides Resend mail for a viewer', async () => {
        setAclRoles(['frosh_mail_archive:read']);
        const { wrapper } = await mountActions(component, props);

        expect(wrapper.get('[data-id="first"]').text()).toBe(
            archive.list.actions.showAction
        );
        expect(wrapper.find(resendAction).exists()).toBe(false);
    });

    /** @behavior */
    it('resends only the selected mail once and refreshes after dispatch', async () => {
        const { wrapper, items, resendMail, search, notify } =
            await mountActions(component, props);
        const sending = Promise.withResolvers<void>();
        const refresh = Promise.withResolvers<typeof items>();
        resendMail.mockReturnValueOnce(sending.promise);
        search.mockReturnValueOnce(refresh.promise);
        const action = wrapper.get('[data-id="second"]').get(resendAction);

        expect(action.text()).toContain(archive.list.actions.resendAction);
        expect(action.text()).toContain('original@example.com');
        await Promise.all([action.trigger('click'), action.trigger('click')]);
        expect(action.attributes('disabled')).toBeDefined();
        expect(resendMail).toHaveBeenCalledExactlyOnceWith('second');
        expect(search).toHaveBeenCalledOnce();
        expect(notify).not.toHaveBeenCalled();

        sending.resolve();
        await flushPromises();

        expect(notify).toHaveBeenCalledExactlyOnceWith({
            variant: 'success',
            ...archive.detail['resend-success-notification'],
        });
        expect(search).toHaveBeenCalledTimes(2);
        expect(wrapper.findAll(`${resendAction}:disabled`)).toHaveLength(
            items.length
        );

        refresh.resolve(items);
        await flushPromises();
        expect(wrapper.findAll(`${resendAction}:enabled`)).toHaveLength(
            items.length
        );
    });

    /**
     * @regression
     * @see https://github.com/FriendsOfShopware/FroshPlatformMailArchive/pull/186
     * @seeException The resend action is specific to this plugin.
     */
    it('keeps resend disabled when another page loads during dispatch', async () => {
        const { wrapper, resendMail, search } = await mountActions(
            component,
            props
        );
        const sending = Promise.withResolvers<void>();
        resendMail.mockReturnValueOnce(sending.promise);
        await wrapper.get(resendAction).trigger('click');

        wrapper
            .getComponent({ name: 'sw-entity-listing' })
            .vm.$emit('page-change', { page: 2, limit: 10 });
        await flushPromises();
        expect(search).toHaveBeenCalledTimes(2);
        expect(wrapper.get(resendAction).attributes('disabled')).toBeDefined();

        sending.resolve();
        await flushPromises();
        expect(search).toHaveBeenCalledTimes(3);
        expect(search).toHaveBeenLastCalledWith(
            expect.objectContaining({ page: 2 })
        );
        expect(
            wrapper.get(resendAction).attributes('disabled')
        ).toBeUndefined();
    });

    /** @behavior */
    it('reports a failed resend and refreshes the list', async () => {
        const { wrapper, resendMail, search, notify } = await mountActions(
            component,
            props
        );
        resendMail.mockRejectedValueOnce(new Error('offline'));

        await wrapper.get(resendAction).trigger('click');
        await flushPromises();

        expect(notify).toHaveBeenCalledExactlyOnceWith({
            variant: 'error',
            ...archive.detail['resend-error-notification'],
        });
        expect(search).toHaveBeenCalledTimes(2);
        expect(
            wrapper.get(resendAction).attributes('disabled')
        ).toBeUndefined();
    });
});
