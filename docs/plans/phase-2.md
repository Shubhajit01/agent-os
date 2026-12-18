# Phase 2

Direction only. Phase 1 adds nothing for it.

- A web app is the control plane. A thin auth and signaling server connects it to devices over WebRTC.
- State moves off the device to the Phase 2 server. There is no local copy in the end.
- Devices must sync, and claims from two devices must be settled. That needs its own design.
- Planning (V1 and the per-project lock) and `claim` need one authority per project: a leader device with a lease, or compare-and-swap refs on the forge. R4 can be best effort (a broken R4 costs a rebase). V1 must be strict.
- Teammates need the Agent OS web app, because the forge does not show tasks.
- Transport Layers name the transport: `DaemonClientWebSocket` for the local GUI, then WebRTC. Handlers are shared by every server listener.
- Later: cloud devpod agents with bring-your-own keys.
- Signing of changes and a key model are decided then.
