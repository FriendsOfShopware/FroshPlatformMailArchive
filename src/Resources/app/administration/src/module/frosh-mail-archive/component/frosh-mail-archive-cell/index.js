import template from './frosh-mail-archive-cell.html.twig';
import { formatAddresses } from '../../util/format-addresses.mjs';
import { formatSize } from '../../util/format-size.mjs';
import { formatTrigger } from '../../util/format-trigger.mjs';
import {
    sendHistory,
    sendHistoryId,
    sendHistoryTooltip,
} from '../../util/send-history.mjs';

/**
 * One cell of a mail archive listing for the columns of util/archive-columns.mjs
 * (METADATA_PROPERTIES), shared by the main list and the customer tab.
 */
Shopware.Component.register('frosh-mail-archive-cell', {
    template,

    inject: ['froshMailArchiveService'],

    props: {
        property: {
            type: String,
            required: true,
        },
        item: {
            type: Object,
            required: true,
        },
        // Attempts of the listed mails by send history id, see loadSendHistories()
        sendHistories: {
            type: Object,
            required: false,
            default: () => ({}),
        },
    },

    computed: {
        date() {
            return Shopware.Filter.getByName('date');
        },
    },

    methods: {
        formatAddresses(addresses) {
            return formatAddresses(addresses) || '-';
        },

        formatSize(bytes) {
            return bytes < 0
                ? this.$t('frosh-mail-archive.detail.attachments.size-unknown')
                : formatSize(bytes);
        },

        downloadAttachment(attachmentId) {
            this.froshMailArchiveService.downloadAttachment(attachmentId);
        },

        sendHistory(item) {
            return sendHistory(item, this.sendHistories[sendHistoryId(item)]);
        },

        sendHistoryLabel(history) {
            const label = this.$t(
                'frosh-mail-archive.list.sendHistory.attempt',
                {
                    position: history.position,
                    total: history.total,
                }
            );

            return history.failed > 0
                ? `${label} · ${this.$t('frosh-mail-archive.list.sendHistory.failed', { count: history.failed })}`
                : label;
        },

        // The admin tooltip renders HTML; sendHistoryTooltip escapes every value
        sendHistoryTooltip(history) {
            return sendHistoryTooltip(
                history,
                (value) =>
                    this.date(value, { hour: '2-digit', minute: '2-digit' }),
                (state) => this.translateState(state),
                this.$t(
                    'frosh-mail-archive.detail.resend-grid.currently-selected'
                )
            );
        },

        translateTriggerType(type) {
            return this.$t(`frosh-mail-archive.trigger.type.${type}`);
        },

        formatTrigger(item) {
            return formatTrigger(item, (type) =>
                this.translateTriggerType(type)
            );
        },

        translateState(state) {
            return this.$t(`frosh-mail-archive.state.${state}`);
        },
    },
});
