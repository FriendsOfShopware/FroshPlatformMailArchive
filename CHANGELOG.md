# 3.9.3

**Fixed**
- Report recent failed deliveries as a warning, counting only the last seven days, so old failures no longer keep the shop status critical ([#176](https://github.com/FriendsOfShopware/FroshPlatformMailArchive/pull/176)).
- Add a composite index for mail transport state and creation date to speed up the health-check query ([#173](https://github.com/FriendsOfShopware/FroshPlatformMailArchive/pull/173)).

