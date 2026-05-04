import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

function App() {
  const [roomCode] = useState(() =>
    Math.random().toString(36).slice(2, 8).toUpperCase(),
  )

  const [status, setStatus] = useState('idle') // idle | ready | calling | answering | connected
  const [error, setError] = useState('')

  const [localStream, setLocalStream] = useState(null)
  const [remoteStream, setRemoteStream] = useState(null)

  const [offerOut, setOfferOut] = useState('')
  const [answerOut, setAnswerOut] = useState('')

  const [offerIn, setOfferIn] = useState('')
  const [answerIn, setAnswerIn] = useState('')

  const [micOn, setMicOn] = useState(true)
  const [camOn, setCamOn] = useState(true)

  const [debugOn, setDebugOn] = useState(true)
  const [debugLines, setDebugLines] = useState([])

  const pcRef = useRef(null)
  const localVideoRef = useRef(null)
  const remoteVideoRef = useRef(null)
  const statsTimerRef = useRef(null)

  const iceServers = useMemo(
    () => [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }],
    [],
  )

  function log(...args) {
    if (!debugOn) return
    const ts = new Date().toLocaleTimeString()
    console.log(`[webrtc ${ts}]`, ...args)
    setDebugLines((prev) => {
      const next = [...prev, `[${ts}] ${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`]
      return next.slice(-200)
    })
  }

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream
    }
  }, [localStream])

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream
    }
  }, [remoteStream])

  async function getCameraAndMic() {
    setError('')
    log('getUserMedia() request...')
    const stream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true,
    })
    log('getUserMedia() success', {
      audioTracks: stream.getAudioTracks().length,
      videoTracks: stream.getVideoTracks().length,
    })
    setLocalStream(stream)
    setMicOn(true)
    setCamOn(true)
    setStatus('ready')
    return stream
  }

  function ensurePeerConnection(stream) {
    if (pcRef.current) return pcRef.current

    const pc = new RTCPeerConnection({ iceServers })

    log('RTCPeerConnection created')

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        log('ICE candidate gathered', { type: e.candidate.type, protocol: e.candidate.protocol })
      } else {
        log('ICE gathering done (null candidate)')
      }
    }

    pc.ontrack = (event) => {
      const [stream] = event.streams
      log('ontrack(): remote track received', {
        kind: event.track?.kind,
        streams: event.streams?.length,
      })
      setRemoteStream(stream)
    }

    pc.onconnectionstatechange = () => {
      log('connectionState:', pc.connectionState)
      if (pc.connectionState === 'connected') setStatus('connected')
      if (pc.connectionState === 'failed') setError('Connection failed. Try again.')
    }

    pc.oniceconnectionstatechange = () => {
      log('iceConnectionState:', pc.iceConnectionState)
    }

    pc.onsignalingstatechange = () => {
      log('signalingState:', pc.signalingState)
    }

    pc.onicegatheringstatechange = () => {
      log('iceGatheringState:', pc.iceGatheringState)
    }

    stream.getTracks().forEach((t) => pc.addTrack(t, stream))
    log('Local tracks added to PC', {
      audio: stream.getAudioTracks().length,
      video: stream.getVideoTracks().length,
    })
    pcRef.current = pc
    return pc
  }

  function waitForIceGatheringComplete(pc) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve()

    return new Promise((resolve) => {
      const onStateChange = () => {
        if (pc.iceGatheringState === 'complete') {
          pc.removeEventListener('icegatheringstatechange', onStateChange)
          log('ICE gathering complete')
          resolve()
        }
      }
      pc.addEventListener('icegatheringstatechange', onStateChange)
    })
  }

  function safeParseSignal(text) {
    const trimmed = (text || '').trim()
    if (!trimmed) throw new Error('Paste the JSON signal first.')
    const obj = JSON.parse(trimmed)
    if (!obj || typeof obj !== 'object') throw new Error('Invalid JSON.')
    if (obj.type !== 'offer' && obj.type !== 'answer') throw new Error('Signal type must be offer/answer.')
    if (typeof obj.sdp !== 'string') throw new Error('Signal must contain sdp string.')
    return obj
  }

  async function createRoom() {
    try {
      setError('')
      setOfferOut('')
      setAnswerOut('')
      setAnswerIn('')

      const stream = localStream || (await getCameraAndMic())
      const pc = ensurePeerConnection(stream)

      setStatus('calling')
      log('createOffer()...')
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      log('setLocalDescription(offer)')
      await waitForIceGatheringComplete(pc)

      setOfferOut(JSON.stringify(pc.localDescription, null, 2))
      log('Offer ready (copy to other browser)')
    } catch (e) {
      setError(e?.message || 'Failed to create room.')
    }
  }

  async function joinRoomCreateAnswer() {
    try {
      setError('')
      setAnswerOut('')

      const offer = safeParseSignal(offerIn)
      log('Parsed offer JSON')
      const stream = localStream || (await getCameraAndMic())
      const pc = ensurePeerConnection(stream)

      setStatus('answering')
      await pc.setRemoteDescription(offer)
      log('setRemoteDescription(offer)')
      log('createAnswer()...')
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      log('setLocalDescription(answer)')
      await waitForIceGatheringComplete(pc)

      setAnswerOut(JSON.stringify(pc.localDescription, null, 2))
      log('Answer ready (send back to offer side)')
    } catch (e) {
      setError(e?.message || 'Failed to join room.')
    }
  }

  async function finishConnectWithAnswer() {
    try {
      setError('')
      const answer = safeParseSignal(answerIn)
      log('Parsed answer JSON')
      const pc = pcRef.current
      if (!pc) throw new Error('Create a room first (Offer side).')
      await pc.setRemoteDescription(answer)
      log('setRemoteDescription(answer) — waiting for connection...')
      // connectionstatechange will flip to connected when ready
    } catch (e) {
      setError(e?.message || 'Failed to apply answer.')
    }
  }

  function toggleMic() {
    if (!localStream) return
    const audioTracks = localStream.getAudioTracks()
    if (audioTracks.length === 0) return
    const next = !micOn
    audioTracks.forEach((t) => (t.enabled = next))
    setMicOn(next)
    log('Mic', next ? 'ON' : 'OFF')
  }

  function toggleCamera() {
    if (!localStream) return
    const videoTracks = localStream.getVideoTracks()
    if (videoTracks.length === 0) return
    const next = !camOn
    videoTracks.forEach((t) => (t.enabled = next))
    setCamOn(next)
    log('Camera', next ? 'ON' : 'OFF')
  }

  useEffect(() => {
    if (status !== 'connected') return
    const pc = pcRef.current
    if (!pc) return

    log('Starting getStats() stream (1s interval)')
    statsTimerRef.current = setInterval(async () => {
      try {
        const stats = await pc.getStats()
        let outAudio
        let outVideo
        let inAudio
        let inVideo
        stats.forEach((r) => {
          if (r.type === 'outbound-rtp' && !r.isRemote) {
            if (r.kind === 'audio') outAudio = r
            if (r.kind === 'video') outVideo = r
          }
          if (r.type === 'inbound-rtp' && !r.isRemote) {
            if (r.kind === 'audio') inAudio = r
            if (r.kind === 'video') inVideo = r
          }
        })

        const line = {
          out: {
            a_bytes: outAudio?.bytesSent,
            v_bytes: outVideo?.bytesSent,
          },
          in: {
            a_bytes: inAudio?.bytesReceived,
            v_bytes: inVideo?.bytesReceived,
          },
        }
        log('stats', line)
      } catch (e) {
        log('getStats error', e?.message || String(e))
      }
    }, 1000)

    return () => {
      clearInterval(statsTimerRef.current)
      statsTimerRef.current = null
    }
  }, [status])

  function hangup() {
    setError('')
    setStatus('idle')
    setOfferOut('')
    setAnswerOut('')
    setOfferIn('')
    setAnswerIn('')
    setRemoteStream(null)

    if (statsTimerRef.current) {
      clearInterval(statsTimerRef.current)
      statsTimerRef.current = null
    }

    if (pcRef.current) {
      try {
        pcRef.current.ontrack = null
        pcRef.current.onconnectionstatechange = null
        pcRef.current.onicecandidate = null
        pcRef.current.oniceconnectionstatechange = null
        pcRef.current.onsignalingstatechange = null
        pcRef.current.onicegatheringstatechange = null
        pcRef.current.close()
      } catch {
        // ignore
      }
      pcRef.current = null
    }

    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop())
    }
    setLocalStream(null)
    setMicOn(true)
    setCamOn(true)
    log('Reset complete')
  }

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <div className="title">WebRTC MVP</div>
          <div className="subtitle">
            No backend. 2-person room via copy/paste signaling.
          </div>
        </div>
        <div className="pill">
          Room: <span className="mono">{roomCode}</span>
        </div>
      </header>

      <main className="layout">
        <section className="card">
          <h2>Step 1: Allow camera & mic</h2>
          <p className="muted">
            You must do this on both browsers. Then either create a room (offer)
            or join a room (answer).
          </p>
          <div className="row">
            <button className="btn" onClick={getCameraAndMic} disabled={!!localStream}>
              {localStream ? 'Camera/Mic ready' : 'Enable camera + mic'}
            </button>
            <button className="btn" onClick={toggleMic} disabled={!localStream}>
              {micOn ? 'Mute' : 'Unmute'}
            </button>
            <button className="btn" onClick={toggleCamera} disabled={!localStream}>
              {camOn ? 'Camera off' : 'Camera on'}
            </button>
            <button className="btn danger" onClick={hangup}>
              Hang up / Reset
            </button>
            <label className="muted small" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={debugOn}
                onChange={(e) => setDebugOn(e.target.checked)}
              />
              Debug logs
            </label>
          </div>

          <div className="status">
            <span className="mono">status:</span> {status}
            {error ? <span className="error mono"> {error}</span> : null}
          </div>
        </section>

        <section className="grid2">
          <div className="card">
            <h2>Participant: You</h2>
            <div className="videoWrap">
              <video ref={localVideoRef} autoPlay playsInline muted />
            </div>
            <div className="small muted">Local preview (muted to avoid echo).</div>
          </div>
          <div className="card">
            <h2>Participant: Remote</h2>
            <div className="videoWrap">
              <video ref={remoteVideoRef} autoPlay playsInline />
            </div>
            <div className="small muted">
              Shows after both sides paste offer + answer.
            </div>
          </div>
        </section>

        <section className="card">
          <h2>Step 2A (Browser A): Create room (Offer)</h2>
          <p className="muted">
            Click create, then copy the “Offer JSON” and send it to Browser B.
          </p>
          <div className="row">
            <button className="btn primary" onClick={createRoom}>
              Create room (make offer)
            </button>
            <button
              className="btn"
              onClick={() => navigator.clipboard.writeText(offerOut)}
              disabled={!offerOut}
            >
              Copy offer
            </button>
          </div>
          <textarea
            className="ta"
            value={offerOut}
            readOnly
            placeholder="Offer JSON appears here…"
          />

          <h2 style={{ marginTop: 16 }}>Step 3A (Browser A): Paste Answer JSON</h2>
          <p className="muted">
            After Browser B generates the answer, paste it here and click connect.
          </p>
          <div className="row">
            <button className="btn primary" onClick={finishConnectWithAnswer} disabled={!answerIn.trim()}>
              Connect using answer
            </button>
            <button className="btn" onClick={() => setAnswerIn('')} disabled={!answerIn}>
              Clear
            </button>
          </div>
          <textarea
            className="ta"
            value={answerIn}
            onChange={(e) => setAnswerIn(e.target.value)}
            placeholder="Paste Answer JSON from Browser B…"
          />
        </section>

        <section className="card">
          <h2>Step 2B (Browser B): Join room (Answer)</h2>
          <p className="muted">
            Paste the Offer JSON from Browser A, then click “Create answer”.
          </p>
          <div className="row">
            <button className="btn primary" onClick={joinRoomCreateAnswer} disabled={!offerIn.trim()}>
              Create answer
            </button>
            <button className="btn" onClick={() => setOfferIn('')} disabled={!offerIn}>
              Clear
            </button>
          </div>
          <textarea
            className="ta"
            value={offerIn}
            onChange={(e) => setOfferIn(e.target.value)}
            placeholder="Paste Offer JSON from Browser A…"
          />

          <h2 style={{ marginTop: 16 }}>Step 3B (Browser B): Copy Answer JSON</h2>
          <p className="muted">
            Copy the answer and send it back to Browser A.
          </p>
          <div className="row">
            <button
              className="btn"
              onClick={() => navigator.clipboard.writeText(answerOut)}
              disabled={!answerOut}
            >
              Copy answer
            </button>
          </div>
          <textarea
            className="ta"
            value={answerOut}
            readOnly
            placeholder="Answer JSON appears here…"
          />
        </section>

        {debugOn ? (
          <section className="card">
            <h2>Realtime logs (also in Console)</h2>
            <div className="row">
              <button className="btn" onClick={() => setDebugLines([])} disabled={debugLines.length === 0}>
                Clear logs
              </button>
            </div>
            <textarea className="ta" readOnly value={debugLines.join('\n')} />
          </section>
        ) : null}
      </main>
    </>
  )
}

export default App
