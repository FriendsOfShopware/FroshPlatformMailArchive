# 3.11.0

**Added**
- Add recipient and order details, resend actions, and resend visibility in customer and order mail tabs ([#193](https://github.com/FriendsOfShopware/FroshPlatformMailArchive/pull/193), [#194](https://github.com/FriendsOfShopware/FroshPlatformMailArchive/pull/194), [#195](https://github.com/FriendsOfShopware/FroshPlatformMailArchive/pull/195)).

**Fixed**
- Prevent archive storage failures and uncommitted archive entries from interrupting delivery or causing queued mails to be sent again ([#191](https://github.com/FriendsOfShopware/FroshPlatformMailArchive/pull/191), [#198](https://github.com/FriendsOfShopware/FroshPlatformMailArchive/pull/198)).
- Avoid loading Flow relations without `flow:read` in related-mail tabs ([#183](https://github.com/FriendsOfShopware/FroshPlatformMailArchive/pull/183)).

