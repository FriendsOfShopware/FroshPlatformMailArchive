# FroshPlatformMailArchive

## Description

This plugin adds an MailArchive to your Shopware-Administration stored in Database.

### Features

* Save all outgoing mails
* Linking to customer
* Resend Mail
* Save attachments
* Download EML
* Search in List

### CC and BCC of older mails

CC and BCC are stored with each archived mail since the migration that added them. For mails archived before that, the list shows no CC; the detail page still reads it from the EML file.
To fill the stored CC of these mails from their EML files, run `bin/console frosh:mail-archive:backfill-cc` (option `--batch-size`, default 500).
BCC cannot be restored, because an EML file never contains it.

### Sales channel of older mails

New mails take their sales channel from the mail data, so mails sent from the administration, the queue worker, scheduled tasks or the console have one too. Earlier mails without a sales channel can be filled with `bin/console frosh:mail-archive:backfill-sales-channel`. The channel of the linked order is exact; the channel of the linked customer is the channel the customer registered in, which is only an approximation.

### Failed mails

When Shopware cannot render the subject, sender name or content of a mail template, or the rendered body is empty, the mail is never sent. The archive keeps such mails as `failed`, together with the error message: recipients, subject (rendered if possible, otherwise the template), sender, sales channel, customer, order, flow, mail template and trigger. There is no content and no EML file, because the mail was never built. Warnings about skipped attachments do not create an entry; the mail is sent and archived as usual.
If the transport fails (for example an SMTP error), the archived mail is marked as `failed` and keeps the error message.
The detail page shows the error message at the top, the list shows it as tooltip on the failed state.

The plugin configuration switch "Archive mails whose template could not be rendered" (default: on) turns this off. Only an explicit "off" disables it, so it is on even if the configuration was never saved.

Failed mails from the flow action "Send email" can be rendered again with "Resend mail": the archive stores the stored part of the flow (IDs and scalar values, the same data Shopware keeps for delayed flow actions) and the action configuration, and the button runs the flow action again. The mail is rendered with the current data and the current template: if the order changed in the meantime, the mail shows the new state. Recipients can be changed in the dialog as for a normal resend. The new mail lands in the same send history; if rendering fails again, another failed attempt is added there and the administration shows the error. If the order or customer of the mail has been deleted, the administration reports that the data no longer exists.
Mails that a plugin sends directly through the mail service, without a flow, cannot be rendered again, because their template data cannot be stored. For them the button is disabled.

Requirements and upgrade notes:

* Archiving failed mails needs Shopware 6.7.16 or later: only since 6.7.16.0 does `MailErrorEvent` carry the mail data and the mail (`getData()`, `getMail()`). On older versions nothing changes: failed renders are only logged, as before, and transport errors are still stored through the mailer's failure event.
* Rendering again uses Shopware's internal flow classes (`FlowFactory`, `SendMailAction`). If a Shopware version changes them, the button reports that the mail cannot be rendered again instead of failing with an error.
* The update adds the columns `error_message` and `flow_replay` to `frosh_mail_archive`. Run the plugin update (or `bin/console database:migrate --all FroshPlatformMailArchive`) before the new code sends mails. Until then the archive cannot be read (the DAL selects the new columns), and storing a transport error fails with "Unknown column".

## Zip-Installation

* Download the [latest plugin version](https://github.com/FriendsOfShopware/FroshPlatformMailArchive/releases/latest/)
* Upload and install plugin using Plugin Manager

## Contributing

Feel free to fork and send [pull requests](https://github.com/FriendsOfShopware/FroshPlatformMailArchive)!

## Administration tests

Tests use the [Vitest Shopware Admin Bridge](https://github.com/FriendsOfShopware/vitest-shopware-admin-bridge), following the FroshTools setup.
Use Node.js 22.12+, 24, or 26+ and npm 10+.
A local Shopware Administration source tree with installed npm dependencies is required.
The bridge discovers it in a Shopware checkout or Composer installation; set `SHOPWARE_ADMINISTRATION_PATH` to select another installation.

```bash
cd src/Resources/app/administration
npm ci
npm run test:unit:doctor
npm run test:unit
```

From the plugin root, `composer test:admin` runs the same suite.
Use `npm run test:unit:watch` in the Administration directory for watch mode.
CI runs the suite against Shopware 6.6, 6.7, and trunk.

## Licence

This project uses the [MIT License](LICENSE.md).
