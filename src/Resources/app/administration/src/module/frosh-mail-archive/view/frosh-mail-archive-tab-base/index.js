import template from './frosh-mail-archive-tab-base.html.twig';
import {
    archiveColumns,
    METADATA_PROPERTIES,
} from '../../util/archive-columns.mjs';
import { loadSendHistories } from '../../util/send-history.mjs';
import { addReadableAssociations } from '../../util/readable-associations.mjs';
import '../../component/frosh-mail-archive-cell';

const { Component } = Shopware;
const { Criteria } = Shopware.Data;

/**
 * Records that the columns of the tab show, with the column that needs each of them.
 */
const COLUMN_ASSOCIATIONS = [
    ['customer', 'customer'],
    ['salesChannel', 'salesChannel'],
    ['order', 'order'],
    ['flow', 'flow'],
    ['mailTemplate', 'mailTemplate.mailTemplateType'],
    ['attachments', 'attachments'],
    ['trigger', 'triggerUser'],
];

/**
 * Card that lists the archived mails of one entity, e.g. a customer or an order.
 *
 * It is not used on its own. A tab extends it and overrides `positionIdentifier` and `mailFilters`,
 * `fullArchiveRoute` if the full archive can be narrowed down, and `excludedColumns` for columns
 * that would show the entity of the tab in every row.
 */
Component.register('frosh-mail-archive-tab-base', {
    template,

    inject: ['acl', 'repositoryFactory'],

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

        /** Columns of the main list that the tab leaves out. */
        excludedColumns() {
            return [];
        },

        mailArchiveRepository() {
            return this.repositoryFactory.create('frosh_mail_archive');
        },

        // A user who may not read flows would only see an empty flow column.
        showFlows() {
            return this.acl.can('flow:read');
        },

        // Same columns as the main list, without those the tab excludes
        columns() {
            return archiveColumns({
                exclude: this.showFlows
                    ? this.excludedColumns
                    : [...this.excludedColumns, 'flow'],
                sortable: false,
            }).map((column) =>
                column.property === 'flow'
                    ? { ...column, routerLink: 'sw.flow.detail' }
                    : column
            );
        },

        // The flow column keeps its own slot in the template
        metadataColumns() {
            return this.columns.filter(
                (column) =>
                    column.property !== 'flow' &&
                    METADATA_PROPERTIES.includes(column.property)
            );
        },

        mailCriteria() {
            const criteria = new Criteria(this.page, this.limit);

            this.mailFilters.forEach((filter) => criteria.addFilter(filter));
            criteria.addSorting(Criteria.sort('createdAt', 'DESC'));

            const shownColumns = this.columns.map((column) => column.property);
            addReadableAssociations(
                criteria,
                this.acl,
                COLUMN_ASSOCIATIONS.filter(([column]) =>
                    shownColumns.includes(column)
                ).map(([, path]) => path)
            );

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
        // A load that was overtaken by a newer one (page or entity changed meanwhile) writes nothing.
        async loadMails() {
            this.loadRequest = (this.loadRequest ?? 0) + 1;
            const request = this.loadRequest;
            const isCurrent = () => request === this.loadRequest;

            this.isLoading = true;
            this.loadFailed = false;

            try {
                const mails = await this.mailArchiveRepository.search(
                    this.mailCriteria
                );
                if (!isCurrent()) {
                    return;
                }
                this.mails = mails;

                const sendHistories = await loadSendHistories(
                    this.mailArchiveRepository,
                    [...mails]
                ).catch(() => ({}));
                if (isCurrent()) {
                    this.sendHistories = sendHistories;
                }
            } catch {
                if (isCurrent()) {
                    this.mails = null;
                    this.sendHistories = {};
                    this.loadFailed = true;
                }
            } finally {
                if (isCurrent()) {
                    this.isLoading = false;
                }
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
