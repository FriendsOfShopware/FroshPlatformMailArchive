const { Component, Mixin } = Shopware;
const { Criteria } = Shopware.Data;
import template from './frosh-mail-archive-detail.twig';
import './frosh-mail-archive-detail.scss';
import { createPreviewDataUrl } from './preview-document.mjs';
import { formatAddresses } from '../../util/format-addresses.mjs';
import { formatSize } from '../../util/format-size.mjs';
import { formatTrigger } from '../../util/format-trigger.mjs';
import { addReadableAssociations } from '../../util/readable-associations.mjs';
import {
    RESEND_MODE,
    escapeHtml,
    resendErrorMessage,
    resendHintKey,
    resendMode,
} from '../../util/resend.mjs';

Component.register('frosh-mail-archive-detail', {
    template,
    inject: ['acl', 'repositoryFactory', 'froshMailArchiveService'],

    data() {
        return {
            archive: null,
            emlHeaders: {},
            mailLoadRequestId: 0,
            previewImageSources: [],
            resendIsLoading: false,
            resendIsSuccessful: false,
            downloadIsLoading: false,
            downloadIsSuccessful: false,
            resendCounter: 0,
            showResendModal: false,
            resendReceiver: [],
        };
    },

    props: {
        archiveId: {
            type: String,
            required: true,
        },
    },

    mixins: [Mixin.getByName('notification')],

    created() {
        this.loadPreviewImageSources();
        this.loadMail();
    },
    watch: {
        archiveId() {
            this.loadMail();
        },
    },
    computed: {
        resendKey() {
            return this.archive.id + this.resendCounter;
        },
        canResend() {
            return resendMode(this.archive) !== RESEND_MODE.NONE;
        },
        isRerender() {
            return resendMode(this.archive) === RESEND_MODE.RERENDER;
        },
        // Escaped: v-tooltip renders HTML
        resendHint() {
            const key = this.archive ? resendHintKey(this.archive) : null;

            return key ? escapeHtml(this.$t(key)) : '';
        },
        repository() {
            return this.repositoryFactory.create('frosh_mail_archive');
        },
        createdAtDate() {
            const locale = Shopware.State.getters.adminLocaleLanguage || 'en';
            const options = {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
            };

            return new Intl.DateTimeFormat(locale, options).format(
                new Date(this.archive.createdAt)
            );
        },
        receiverText() {
            let text = [];

            Object.keys(this.archive.receiver).forEach((key) => {
                text.push(`${this.archive.receiver[key]} <${key}>`);
            });

            return text.join(',');
        },
        senderText() {
            let text = [];

            Object.keys(this.archive.sender).forEach((key) => {
                text.push(`${this.archive.sender[key]} <${key}>`);
            });

            return text.join(',');
        },
        // The EML header is the first source; the stored lists cover mails whose EML has no such header (Bcc never has one)
        ccText() {
            return (
                this.emlHeaders.Cc || formatAddresses(this.archive.cc) || '-'
            );
        },
        bccText() {
            return (
                this.emlHeaders.Bcc || formatAddresses(this.archive.bcc) || '-'
            );
        },
        triggerText() {
            return formatTrigger(this.archive, (type) =>
                this.$t(`frosh-mail-archive.trigger.type.${type}`)
            );
        },
        htmlText() {
            return this.getContent(this.archive.htmlText);
        },
        plainText() {
            return this.getContent(this.archive.plainText);
        },
        attachmentsColumns() {
            return [
                {
                    property: 'fileName',
                    label: this.$t(
                        'frosh-mail-archive.detail.attachments.file-name'
                    ),
                    rawData: true,
                },
                {
                    property: 'fileSize',
                    label: this.$t(
                        'frosh-mail-archive.detail.attachments.size'
                    ),
                    rawData: true,
                },
                {
                    property: 'contentType',
                    label: this.$t(
                        'frosh-mail-archive.detail.attachments.type'
                    ),
                    rawData: true,
                },
            ];
        },
    },

    methods: {
        loadMail() {
            const archiveId = this.archiveId;
            const requestId = ++this.mailLoadRequestId;
            this.emlHeaders = {};
            this.archive = null;

            this.repository
                .get(archiveId, Shopware.Context.api, this.archiveCriteria())
                .then((archive) => {
                    if (
                        requestId === this.mailLoadRequestId &&
                        archiveId === this.archiveId
                    ) {
                        this.archive = archive;
                    }
                });

            this.froshMailArchiveService
                .fetchEmlHeaders(archiveId)
                .then((headers) => {
                    if (
                        requestId === this.mailLoadRequestId &&
                        archiveId === this.archiveId
                    ) {
                        this.emlHeaders = headers;
                    }
                })
                .catch(() => {
                    if (
                        requestId === this.mailLoadRequestId &&
                        archiveId === this.archiveId
                    ) {
                        this.emlHeaders = {};
                    }
                });
        },
        archiveCriteria() {
            const criteria = new Criteria();
            addReadableAssociations(criteria, this.acl, [
                'attachments',
                'customer',
                'order',
                'flow',
                'triggerUser',
                'mailTemplate.mailTemplateType',
            ]);

            return criteria;
        },
        // Loads the shown mail again without clearing the page, e.g. after the server changed its state
        refreshArchive() {
            const archiveId = this.archiveId;
            const requestId = this.mailLoadRequestId;

            return this.repository
                .get(archiveId, Shopware.Context.api, this.archiveCriteria())
                .then((archive) => {
                    if (
                        archive &&
                        requestId === this.mailLoadRequestId &&
                        archiveId === this.archiveId
                    ) {
                        this.archive = archive;
                    }
                })
                .catch(() => {});
        },
        loadPreviewImageSources() {
            this.froshMailArchiveService
                .fetchPreviewImageSources()
                .then((sources) => {
                    this.previewImageSources = sources;
                })
                .catch(() => {
                    this.previewImageSources = [];
                });
        },
        getContent(html) {
            return createPreviewDataUrl(
                html,
                this.$sanitize,
                this.previewImageSources
            );
        },
        openCustomer() {
            this.$router.push({
                name: 'sw.customer.detail',
                params: { id: this.archive.customer.id },
            });
        },
        resendFinish() {
            this.resendIsSuccessful = false;
        },
        downloadFinish() {
            this.downloadIsSuccessful = false;
        },
        openResendModal() {
            if (!this.canResend) {
                return;
            }

            this.resendReceiver = Object.entries(this.archive.receiver).map(
                ([mail, name]) => {
                    return name ? `${name} <${mail}>` : mail;
                }
            );
            this.showResendModal = true;
        },
        closeResendModal() {
            this.showResendModal = false;
        },
        resendMail() {
            this.resendIsLoading = true;

            this.froshMailArchiveService
                .resendMail(this.archive.id, this.resendReceiver)
                .then(() => {
                    this.resendIsSuccessful = true;
                    this.showResendModal = false;
                    // The server marks the mail as resent, so an error shown above is no longer current
                    this.refreshArchive();
                    this.createNotificationSuccess({
                        title: this.$t(
                            'frosh-mail-archive.detail.resend-success-notification.title'
                        ),
                        message: this.$t(
                            'frosh-mail-archive.detail.resend-success-notification.message'
                        ),
                    });
                })
                .catch((error) => {
                    this.resendIsSuccessful = false;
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
                .finally(() => {
                    this.resendIsLoading = false;
                    this.resendCounter++;
                });
        },
        downloadMail() {
            this.downloadIsLoading = true;

            this.froshMailArchiveService
                .downloadMail(this.archive.id)
                .then(() => {
                    this.downloadIsSuccessful = true;
                })
                .catch(() => {
                    this.downloadIsSuccessful = false;
                })
                .finally(() => {
                    this.downloadIsLoading = false;
                });
        },
        downloadAttachment(attachmentId) {
            this.froshMailArchiveService.downloadAttachment(attachmentId);
        },
        formatSize(bytes) {
            return formatSize(bytes);
        },
    },
});
