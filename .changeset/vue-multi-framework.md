---
'@makoojs/vue': minor
---

- breaking: return Promises from `vueAdapter.mount` and `vueAdapter.unmount`, following the asynchronous `MountAdapter` contract

- breaking: remove `MAKOO_VUE_LISTENER_NOT_FOUND` in favor of Core's `MAKOO_ATTACHED_LISTENER_NOT_FOUND`, and remove `MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED`

- feat: report errors thrown by component lifecycle hooks during mount and unmount to Core

- breaking: require `@makoojs/core` `^0.7.0` as a peer dependency
