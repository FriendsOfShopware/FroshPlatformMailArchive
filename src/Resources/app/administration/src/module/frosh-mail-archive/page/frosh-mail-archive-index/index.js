const { Component, Mixin } = Shopware;
const { Criteria } = Shopware.Data;
const utils = Shopware.Utils;
import template from './frosh-mail-archive-index.twig';
import './frosh-mail-archive-index.scss';
import { getDeleteErrorDetail } from './delete-error.mjs';
import { TRIGGER_TYPES } from '../../util/format-trigger.mjs';
import {
    archiveColumns,
    METADATA_PROPERTIES,
} from '../../util/archive-columns.mjs';
import { loadSendHistories } from '../../util/send-history.mjs';
import { addReadableAssociations } from '../../util/readable-associations.mjs';
import '../../component/frosh-mail-archive-cell';
import {
    canResend,
    escapeHtml,
    failedStateTooltip,
    resendErrorMessage,
    resendHintKey,
} from '../../util/resend.mjs';

const emptyFilter = () => ({
    salesChannelId: null,
    transportState: null,
    customerId: null,
    dateFrom: null,
    dateTo: null,
    term: null,
    sender: null,
    cc: null,
    bcc: null,
    orderId: null,
    flowId: null,
    mailTemplateTypeId: null,
    attachments: null,
    sendHistory: null,
    triggerType: null,
});

Component.register('frosh-mail-archive-index', {
    template,
    inject: ['acl', 'repositoryFactory', 'froshMailArchiveService'],
    mixins: [Mixin.getByName('listing'), Mixin.getByName('notification')],

    metaInfo() {
        return {
            title: this.$createTitle(),
        };
    },

    data() {
        return {
            page: 1,
            limit: 25,
            total: 0,
            repository: null,
            items: null,
            isLoading: true,
            filter: emptyFilter(),
            selectedItems: {},
            sendHistories: {},
        };
    },

    computed: {
        columns() {
            return archiveColumns();
        },
        metadataColumns() {
            return this.columns.filter((column) =>
                METADATA_PROPERTIES.includes(column.property)
            );
        },
        mailArchiveRepository() {
            return this.repositoryFactory.create('frosh_mail_archive');
        },
        date() {
            return Shopware.Filter.getByName('date');
        },
        attachmentsOptions() {
            return [
                {
                    value: 'with',
                    label: this.$t(
                        'frosh-mail-archive.list.sidebar.filters.attachmentsWith'
                    ),
                },
                {
                    value: 'without',
                    label: this.$t(
                        'frosh-mail-archive.list.sidebar.filters.attachmentsWithout'
                    ),
                },
            ];
        },
        sendHistoryOptions() {
            return [
                {
                    value: 'multiple',
                    label: this.$t(
                        'frosh-mail-archive.list.sidebar.filters.sendHistoryMultiple'
                    ),
                },
                {
                    value: 'single',
                    label: this.$t(
                        'frosh-mail-archive.list.sidebar.filters.sendHistorySingle'
                    ),
                },
            ];
        },
        triggerTypeOptions() {
            return TRIGGER_TYPES.map((type) => ({
                value: type,
                label: this.translateTriggerType(type),
            }));
        },
        transportStateOptions() {
            return [
                {
                    value: 'failed',
                    label: this.translateState('failed'),
                },
                {
                    value: 'sent',
                    label: this.translateState('sent'),
                },
                {
                    value: 'pending',
                    label: this.translateState('pending'),
                },
                {
                    value: 'resent',
                    label: this.translateState('resent'),
                },
            ];
        },
    },

    methods: {
        // Loads every attempt of the listed mails in one request. A request that was overtaken by a
        // newer one neither writes its result nor reports its error.
        async loadSendHistories(mails) {
            this.sendHistoryRequest = (this.sendHistoryRequest ?? 0) + 1;
            const request = this.sendHistoryRequest;

            try {
                const sendHistories = await loadSendHistories(
                    this.mailArchiveRepository,
                    mails
                );

                if (request === this.sendHistoryRequest) {
                    this.sendHistories = sendHistories;
                }
            } catch (error) {
                if (request === this.sendHistoryRequest) {
                    throw error;
                }
            }
        },

        translateTriggerType(type) {
            return this.$t(`frosh-mail-archive.trigger.type.${type}`);
        },

        translateState(state) {
            return this.$t(`frosh-mail-archive.state.${state}`);
        },

        getDateBoundary(value, endOfDay) {
            // A date-only string (YYYY-MM-DD) would be parsed as UTC, so append the time to parse it as local time
            const date = new Date(
                value.length === 10 ? `${value}T00:00:00` : value
            );

            if (endOfDay) {
                date.setHours(23, 59, 59, 999);
            } else {
                date.setHours(0, 0, 0, 0);
            }

            return date.toISOString();
        },

        updateData(query) {
            for (const filter in this.filter) {
                this.filter[filter] = query[filter] ?? null;
            }
        },

        saveFilters() {
            this.updateRoute(
                {
                    limit: this.limit,
                    page: this.page,
                    term: this.term,
                    sortBy: this.sortBy,
                    sortDirection: this.sortDirection,
                    naturalSorting: this.naturalSorting,
                },
                this.filter
            );
        },

        getList() {
            this.isLoading = true;

            const criteria = new Criteria(this.page, this.limit);
            criteria.setTerm(this.term);
            addReadableAssociations(criteria, this.acl, [
                'customer',
                'salesChannel',
                'order',
                'flow',
                'mailTemplate.mailTemplateType',
                'attachments',
                'triggerUser',
            ]);

            if (this.filter.transportState) {
                criteria.addFilter(
                    Criteria.equals(
                        'transportState',
                        this.filter.transportState
                    )
                );
            }

            if (this.filter.salesChannelId) {
                criteria.addFilter(
                    Criteria.equals(
                        'salesChannelId',
                        this.filter.salesChannelId
                    )
                );
            }

            if (this.filter.customerId) {
                criteria.addFilter(
                    Criteria.equals('customerId', this.filter.customerId)
                );
            }

            for (const field of ['sender', 'cc', 'bcc']) {
                if (this.filter[field]) {
                    criteria.addFilter(
                        Criteria.contains(field, this.filter[field])
                    );
                }
            }

            for (const field of ['orderId', 'flowId']) {
                if (this.filter[field]) {
                    criteria.addFilter(
                        Criteria.equals(field, this.filter[field])
                    );
                }
            }

            if (this.filter.triggerType) {
                criteria.addFilter(
                    Criteria.equals('triggerType', this.filter.triggerType)
                );
            }

            if (this.filter.mailTemplateTypeId) {
                criteria.addFilter(
                    Criteria.equals(
                        'mailTemplate.mailTemplateTypeId',
                        this.filter.mailTemplateTypeId
                    )
                );
            }

            if (this.filter.attachments) {
                const noAttachment = Criteria.equals('attachments.id', null);

                criteria.addFilter(
                    this.filter.attachments === 'with'
                        ? Criteria.not('AND', [noAttachment])
                        : noAttachment
                );
            }

            if (this.filter.sendHistory) {
                // a mail with resends, or a resend itself
                const multiple = Criteria.multi('OR', [
                    Criteria.not('AND', [
                        Criteria.equals('sourceMailId', null),
                    ]),
                    Criteria.not('AND', [
                        Criteria.equals('sourceMails.id', null),
                    ]),
                ]);

                criteria.addFilter(
                    this.filter.sendHistory === 'multiple'
                        ? multiple
                        : Criteria.not('OR', [multiple])
                );
            }

            const dateRange = {};

            if (this.filter.dateFrom) {
                dateRange.gte = this.getDateBoundary(
                    this.filter.dateFrom,
                    false
                );
            }

            if (this.filter.dateTo) {
                dateRange.lte = this.getDateBoundary(this.filter.dateTo, true);
            }

            if (Object.keys(dateRange).length > 0) {
                criteria.addFilter(Criteria.range('createdAt', dateRange));
            }

            if (this.filter.term) {
                criteria.setTerm(this.filter.term);
            }

            criteria.addSorting(Criteria.sort('createdAt', 'DESC'));

            return this.mailArchiveRepository
                .search(criteria, Shopware.Context.api)
                .then(async (searchResult) => {
                    this.items = searchResult;
                    this.total = searchResult.total;
                    this.saveFilters();

                    // The send history only adds markers to the rows: the mails show even when it fails.
                    try {
                        await this.loadSendHistories([...searchResult]);
                    } catch {
                        // no markers rather than those of the previous page
                        this.sendHistories = {};
                    }
                })
                .finally(() => {
                    this.isLoading = false;
                });
        },

        canResend(item) {
            return canResend(item);
        },

        // Hint for re-rendered and not resendable mails, empty for an ordinary resend (escaped: v-tooltip renders HTML)
        resendHint(item) {
            const key = resendHintKey(item);

            return key ? escapeHtml(this.$t(key)) : '';
        },

        resendTooltip(item) {
            return (
                this.resendHint(item) ||
                escapeHtml(
                    this.$t('frosh-mail-archive.list.actions.resendAction')
                )
            );
        },

        failedStateTooltip(item) {
            return failedStateTooltip(
                item,
                this.$t('frosh-mail-archive.list.columns.transportFailed')
            );
        },

        resendMail(item) {
            if (!canResend(item)) {
                return;
            }

            this.isLoading = true;

            this.froshMailArchiveService
                .resendMail(item.id)
                .then(async () => {
                    this.createNotificationSuccess({
                        title: this.$t(
                            'frosh-mail-archive.detail.resend-success-notification.title'
                        ),
                        message: this.$t(
                            'frosh-mail-archive.detail.resend-success-notification.message'
                        ),
                    });
                    await this.getList();
                })
                .catch(async (error) => {
                    this.createNotificationError({
                        title: this.$t(
                            'frosh-mail-archive.detail.resend-error-notification.title'
                        ),
                        message: resendErrorMessage(
                            error,
                            (key, params) => this.$t(key, params),
                            'frosh-mail-archive.detail.resend-error-notification.message'
                        ),
                    });
                    // a failed re-render adds a failed attempt to the send history
                    await this.getList();
                })
                .finally(() => {
                    this.isLoading = false;
                });
        },

        onBulkResendClick() {
            // Mails that cannot be sent again (no EML, no body, no flow replay) are skipped instead of stopping the run
            const ids = Object.entries(this.selectedItems)
                .filter(([, item]) => canResend(item))
                .map(([id]) => id);
            if (ids.length === 0) {
                return;
            }
            this.isLoading = true;

            return this.bulkResendFunc(ids)
                .catch((error) => {
                    this.createNotificationError({
                        title: this.$t(
                            'frosh-mail-archive.detail.resend-error-notification.title'
                        ),
                        message: resendErrorMessage(
                            error,
                            (key, params) => this.$t(key, params),
                            'frosh-mail-archive.detail.resend-error-notification.message'
                        ),
                    });
                })
                .finally(async () => {
                    try {
                        this.$refs.table?.resetSelection();
                        await this.getList();
                    } finally {
                        this.isLoading = false;
                    }
                });
        },

        async bulkResendFunc(ids) {
            for (const id of ids) {
                await this.froshMailArchiveService.resendMail(id);
            }
        },

        onSelectionChanged(selection) {
            this.selectedItems = selection;
        },

        onDeleteFailed({ errorResponse }) {
            const detail = getDeleteErrorDetail(errorResponse);

            // The notification renders its message as html
            this.createNotificationError({
                title: this.$t('frosh-mail-archive.title'),
                message:
                    detail !== null && detail !== undefined
                        ? escapeHtml(detail)
                        : this.$t(
                              'frosh-mail-archive.list.actions.deleteError'
                          ),
            });
        },

        resetFilter() {
            this.filter = emptyFilter();
        },
    },

    watch: {
        filter: {
            deep: true,
            handler: utils.debounce(function () {
                this.getList();
            }, 400),
        },
    },
});
