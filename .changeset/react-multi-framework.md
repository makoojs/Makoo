---
'@makoojs/react': minor
---

- breaking: return Promises from `reactAdapter.mount` and `reactAdapter.unmount`, following the asynchronous `MountAdapter` contract; `mount` settles after the first commit

- breaking: remove `MAKOO_REACT_LISTENER_NOT_FOUND` in favor of Core's `MAKOO_ATTACHED_LISTENER_NOT_FOUND`

- feat: report errors thrown during the first commit and during unmount to Core

- fix: keep `useListener` on its registration until `name` changes

- breaking: require `@makoojs/core` `^0.7.0` as a peer dependency
