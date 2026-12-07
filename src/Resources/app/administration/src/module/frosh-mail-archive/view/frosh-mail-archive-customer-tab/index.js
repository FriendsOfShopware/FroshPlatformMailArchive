import template from './frosh-mail-archive-customer-tab.html.twig';

const { Component } = Shopware;
const { Criteria } = Shopware.Data;
import {
    archiveColumns,
    METADATA_PROPERTIES,
} from '../../util/archive-columns.mjs';
import { loadSendHistories } from '../../util/send-history.mjs';
import { addReadableAssociations } from '../../util/readable-associations.mjs';
import '../../component/frosh-mail-archive-cell';

Component.register('frosh-mail-archive-customer-tab', {
    template,

    inject: ['acl', 'repositoryFactory'],

    props: {
        customer: {
            type: Object,
            required: true,
        },
    },

    data() {
        return {
            mails: null,
            isLoading: false,
            loadFailed: false,
            page: 1,
            limit: 10,
            sendHistories: {},
        };
    },

    computed: {
        mailArchiveRepository() {
            return this.repositoryFactory.create('frosh_mail_archive');
        },

        // Same columns as the main list; the customer is always the one of this tab
        columns() {
            return archiveColumns({ exclude: ['customer'], sortable: false });
        },

        metadataColumns() {
            return this.columns.filter((column) =>
                METADATA_PROPERTIES.includes(column.property)
            );
        },

        mailCriteria() {
            const criteria = new Criteria(this.page, this.limit);
            const customerFilters = [
                Criteria.equals('customerId', this.customer.id),
            ];

            if (this.customer.email) {
                customerFilters.push(
                    Criteria.contains(
                        'receiver',
                        JSON.stringify(this.customer.email)
                    )
                );
            }

            criteria.addFilter(Criteria.multi('OR', customerFilters));
            addReadableAssociations(criteria, this.acl, [
                'salesChannel',
                'order',
                'flow',
                'mailTemplate.mailTemplateType',
                'attachments',
                'triggerUser',
            ]);
            criteria.addSorting(Criteria.sort('createdAt', 'DESC'));

            return criteria;
        },

        customerIdentity() {
            return JSON.stringify([this.customer.id, this.customer.email]);
        },

        fullArchiveRoute() {
            return {
                name: 'frosh.mail.archive.list',
                query: { term: this.customer.email },
            };
        },

        date() {
            return Shopware.Filter.getByName('date');
        },
    },

    watch: {
        customerIdentity: {
            immediate: true,
            handler() {
                this.page = 1;
                this.loadMails();
            },
        },
    },

    methods: {
        async loadMails() {
            this.isLoading = true;
            this.loadFailed = false;

            try {
                const mails = await this.mailArchiveRepository.search(
                    this.mailCriteria
                );
                this.mails = mails;
                this.sendHistories = await loadSendHistories(
                    this.mailArchiveRepository,
                    [...mails]
                ).catch(() => ({}));
            } catch {
                this.mails = null;
                this.sendHistories = {};
                this.loadFailed = true;
            } finally {
                this.isLoading = false;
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
    },
});
