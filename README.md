# WebRTC MVP (React + JavaScript, No Backend)

A **2‑person WebRTC video call MVP** built with **React (Vite) + plain JavaScript**.

Key constraint: **no backend**.  
So this app uses **manual signaling (copy/paste)** to exchange WebRTC messages.

## What you get

- **2 participants**: You + Remote
- **Mute / Unmute**
- **Camera off / on**
- **Hang up / Reset**
- **Debug logs**: realtime events + `getStats()` bytes counters

## Run locally

```bash
npm install
npm run dev
```

Open the printed URL in **two tabs** (or two browsers / devices).

## Big picture (diagram)

### 1) Signaling (copy/paste JSON)

WebRTC needs an initial handshake (Offer/Answer). Normally a backend sends these messages.  
Here **you** deliver them manually.

```
Browser A (Offer side)                         Browser B (Answer side)
----------------------                         -----------------------
createOffer() + setLocalDescription()
      |
      |  copy/paste Offer JSON  ---------------------------->
      |                                                    setRemoteDescription(offer)
      |                                                    createAnswer() + setLocalDescription()
      |  <----------------------------  copy/paste Answer JSON
setRemoteDescription(answer)

Now ICE checks run and media flows peer-to-peer (P2P).
```

### 2) Media flow (after connect)

```
Your camera+mic  --->  RTCPeerConnection  ===(P2P)===>  RTCPeerConnection  --->  Remote video/audio
```

## How to use (step-by-step)

### Step 1 (both browsers): allow permissions

- Click **Enable camera + mic**

If permissions are blocked, fix it in browser site settings and reload.

### Step 2A (Browser A): create room (Offer)

- Click **Create room (make offer)**
- Click **Copy offer**
- Send the Offer JSON to Browser B (chat, email, paste, etc.)

### Step 2B (Browser B): join room (Answer)

- Paste the Offer JSON into **Join room (Answer)**
- Click **Create answer**
- Click **Copy answer**
- Send the Answer JSON back to Browser A

### Step 3A (Browser A): finish connect

- Paste Answer JSON into **Paste Answer JSON**
- Click **Connect using answer**

When connected, the **Remote** video should appear.

## How the code works (simple mental model)

Everything is in `src/App.jsx`.

### Step A: capture local media

- `navigator.mediaDevices.getUserMedia({ video: true, audio: true })`
- Store it in `localStream`
- Show it in the local `<video>` preview

### Step B: create a peer connection

- `new RTCPeerConnection({ iceServers })`
- Add your tracks: `pc.addTrack(track, localStream)`
- Listen for remote tracks: `pc.ontrack = (...) => setRemoteStream(...)`

### Step C: do Offer/Answer signaling

- **Offer side**: `createOffer()` → `setLocalDescription(offer)` → copy `pc.localDescription`
- **Answer side**: `setRemoteDescription(offer)` → `createAnswer()` → `setLocalDescription(answer)` → copy `pc.localDescription`
- **Offer side finish**: `setRemoteDescription(answer)`

### Step D: ICE connects the network path

Once both sides have descriptions, WebRTC performs ICE connectivity checks.  
When it finds a working path you’ll see `connectionState: connected`.

## ICE, STUN, and TURN (detailed, step-by-step)

### What is ICE?

**ICE** = Interactive Connectivity Establishment.  
It’s the process WebRTC uses to find a working network route between two peers.

Because most users are behind **NAT** (home/office routers), a browser often can’t be reached directly.

### What is STUN?

**STUN** servers help your browser discover a “public-facing” address/port as seen from the internet.

In this project we use:

```js
const iceServers = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
]
```

What that means:

- WebRTC asks the STUN server: **“What IP:port do I look like from the outside?”**
- The browser then produces extra ICE candidates (often called **srflx** candidates)
- These candidates get included in the Offer/Answer JSON you copy/paste

Why you need STUN:

- Without STUN, connections may only work on the **same Wi‑Fi/LAN**
- With STUN, many NAT-to-NAT calls work

### What is TURN (and why it’s not included)?

**TURN** is a relay server. If peers cannot connect directly (strict NAT / enterprise firewall), TURN can relay media:

```
Browser A  ====>  TURN relay server  ====>  Browser B
```

TURN **requires a server**, so it violates “no backend”.  
If you want maximum reliability across all networks, you must add TURN (self-host or paid provider).

## “Raw data” / realtime streaming visibility

Browsers generally do **not** expose the raw media payload bytes of RTP to JavaScript.

What you can observe live:

- **WebRTC events** (ICE candidates, state changes, tracks)
- **Live counters** via `pc.getStats()` (bytes sent/received, etc.)

If you want truly “raw data you control”, add a **WebRTC DataChannel** and log the messages.

## Troubleshooting

- **Remote video not showing**
  - Ensure you completed the exact copy/paste order (Offer → Answer → Apply Answer).
  - Try **Hang up / Reset** on both browsers and repeat.
  - Try different networks. Some networks need TURN.

- **Echo**
  - The local preview is muted, but if you open two tabs on one machine you can still get feedback from speakers.
  - Use headphones while testing.

## Project structure

- `src/App.jsx`: UI + full WebRTC logic
- `src/App.css`, `src/index.css`: styling
- `vite.config.js`: dev server settings (including allowed hosts if using ngrok)

