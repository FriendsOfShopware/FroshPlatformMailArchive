import template from './frosh-mail-archive-tab-base.html.twig';

const { Component, Mixin } = Shopware;
const { Criteria } = Shopware.Data;

/**
 * Card that lists the archived mails of one entity, e.g. a customer or an order.
 *
 * It is not used on its own. A tab extends it and overrides `positionIdentifier` and `mailFilters`,
 * and `fullArchiveRoute` if the full archive can be narrowed down, and `emptyStateTitle` for its own empty text.
 */
Component.register('frosh-mail-archive-tab-base', {
    template,

    inject: ['repositoryFactory', 'acl', 'froshMailArchiveService'],

    mixins: [Mixin.getByName('notification')],

    data() {
        return {
            mails: null,
            isLoadingMails: false,
            isResending: false,
            loadFailed: false,
            page: 1,
            limit: 10,
        };
    },

    computed: {
        /** CSS class and position identifier of the card. */
        positionIdentifier() {
            return null;
        },

        /** Criteria filters that select the mails of the entity. */
        mailFilters() {
            return [];
        },

        fullArchiveRoute() {
            return { name: 'frosh.mail.archive.list' };
        },

        emptyStateTitle() {
            return this.$tc('frosh-mail-archive.relatedMails.empty');
        },

        mailArchiveRepository() {
            return this.repositoryFactory.create('frosh_mail_archive');
        },

        isLoading() {
            return this.isLoadingMails || this.isResending;
        },

        canResend() {
            return this.acl.can('frosh_mail_archive:resend');
        },

        // Only the customer tab lists mails from different orders.
        showOrders() {
            return false;
        },

        // Loading the flow without the privilege to read flows fails the whole search.
        showFlows() {
            return this.acl.can('flow:read');
        },

        columns() {
            const columns = [
                {
                    property: 'createdAt',
                    dataIndex: 'createdAt',
                    sortable: false,
                    label: 'frosh-mail-archive.list.columns.sentDate',
                    primary: true,
                    routerLink: 'frosh.mail.archive.detail',
                },
                {
                    property: 'subject',
                    dataIndex: 'subject',
                    sortable: false,
                    label: 'frosh-mail-archive.list.columns.subject',
                    routerLink: 'frosh.mail.archive.detail',
                },
                {
                    property: 'transportState',
                    dataIndex: 'transportState',
                    sortable: false,
                    label: 'frosh-mail-archive.list.columns.transportState',
                },
                {
                    property: 'receiver',
                    dataIndex: 'receiver',
                    sortable: false,
                    label: 'frosh-mail-archive.list.columns.receiver',
                },
            ];

            if (this.showOrders) {
                columns.push({
                    property: 'order',
                    dataIndex: 'order',
                    sortable: false,
                    label: 'frosh-mail-archive.detail.metadata.order',
                    routerLink: this.acl.can('order.viewer')
                        ? 'sw.order.detail'
                        : null,
                });
            }

            if (this.showFlows) {
                columns.push({
                    property: 'flow',
                    dataIndex: 'flow',
                    sortable: false,
                    label: 'frosh-mail-archive.list.columns.flow',
                    routerLink: 'sw.flow.detail',
                });
            }

            return columns;
        },

        mailCriteria() {
            const criteria = new Criteria(this.page, this.limit);

            this.mailFilters.forEach((filter) => criteria.addFilter(filter));
            criteria.addSorting(Criteria.sort('createdAt', 'DESC'));

            if (this.showOrders) {
                criteria.addAssociation('order');
                criteria.addAssociation('sourceMail.order');
            }

            if (this.showFlows) {
                criteria.addAssociation('flow');
            }

            return criteria;
        },

        // The filters are rebuilt on every change of the entity, even if they stay the same.
        // Comparing them as text reloads the mails only when they select something else.
        mailFilterIdentity() {
            return JSON.stringify(this.mailFilters);
        },

        date() {
            return Shopware.Filter.getByName('date');
        },
    },

    watch: {
        mailFilterIdentity: {
            immediate: true,
            handler() {
                this.page = 1;
                this.loadMails();
            },
        },
    },

    methods: {
        async loadMails() {
            this.isLoadingMails = true;
            this.loadFailed = false;

            try {
                this.mails = await this.mailArchiveRepository.search(
                    this.mailCriteria
                );
            } catch {
                this.mails = null;
                this.loadFailed = true;
            } finally {
                this.isLoadingMails = false;
            }
        },

        onPageChange({ page, limit }) {
            this.page = page;
            this.limit = limit;
            this.loadMails();
        },

        translateState(state) {
            return this.$t(`frosh-mail-archive.state.${state}`);
        },

        async resendMail(item) {
            if (this.isLoading || !this.canResend) {
                return;
            }

            this.isResending = true;

            try {
                await this.froshMailArchiveService.resendMail(item.id);
                this.createNotificationSuccess({
                    title: this.$t(
                        'frosh-mail-archive.detail.resend-success-notification.title'
                    ),
                    message: this.$t(
                        'frosh-mail-archive.detail.resend-success-notification.message'
                    ),
                });
            } catch {
                this.createNotificationError({
                    title: this.$t(
                        'frosh-mail-archive.detail.resend-error-notification.title'
                    ),
                    message: this.$t(
                        'frosh-mail-archive.detail.resend-error-notification.message'
                    ),
                });
            } finally {
                await this.loadMails();
                this.isResending = false;
            }
        },

        // A resent mail is archived without an order; the mail it was resent from has it.
        mailOrder(item) {
            return item.order ?? item.sourceMail?.order ?? null;
        },
    },
});
