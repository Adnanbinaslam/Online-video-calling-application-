/**
 * ============================================================================
 * CALLSYNC - MODERN VIDEO CALLING APPLICATION
 * Vanilla JavaScript + WebRTC Implementation
 * ============================================================================
 */

// DOM Elements
const localVideo = document.getElementById('localVideo');
const remoteVideo = document.getElementById('remoteVideo');
const startBtn = document.getElementById('startBtn');
const callBtn = document.getElementById('callBtn');
const hangupBtn = document.getElementById('hangupBtn');
const userIdDisplay = document.getElementById('userId');
const remoteUserIdInput = document.getElementById('remoteUserId');
const statusDiv = document.getElementById('status');
const statusIcon = document.getElementById('statusIcon');
const logList = document.getElementById('logList');

// WebRTC Objects
let localStream = null;
let peerConnection = null;
let signalingSocket = null;
let currentUserId = null;
let remoteUserId = null;

// ICE Servers
const iceServers = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
    ]
};

// ============================================================================
// UTILITY FUNCTIONS - LOGGING & STATUS
// ============================================================================

function addLog(message) {
    console.log(message);
    const logEntry = document.createElement('div');
    logEntry.className = 'log-entry';
    const timestamp = new Date().toLocaleTimeString();
    logEntry.textContent = `[${timestamp}] ${message}`;
    logList.appendChild(logEntry);
    logList.scrollTop = logList.scrollHeight;
}

function updateStatus(message, icon = '🟡', isError = false) {
    statusDiv.textContent = message;
    statusIcon.textContent = icon;
    
    // Color based on status
    if (isError) {
        statusIcon.textContent = '🔴';
    } else if (message.includes('Connected') || message.includes('active')) {
        statusIcon.textContent = '🟢';
    }
    
    addLog(`📊 ${message}`);
}

// ============================================================================
// WEBRTC SETUP - LOCAL STREAM
// ============================================================================

async function startCamera() {
    try {
        addLog('🎥 Requesting camera and microphone...');
        updateStatus('Requesting camera access...', '⏳');
        
        localStream = await navigator.mediaDevices.getUserMedia({
            video: { width: 1280, height: 720 },
            audio: true
        });

        localVideo.srcObject = localStream;
        addLog('✅ Camera started successfully');
        updateStatus('Camera ON - Ready to make calls', '🟢');

        callBtn.disabled = false;
        startBtn.disabled = true;

    } catch (error) {
        addLog('❌ Camera error: ' + error.message);
        updateStatus('Camera access denied: ' + error.message, '🔴', true);
    }
}

// ============================================================================
// WEBSOCKET SIGNALING
// ============================================================================

function connectSignaling() {
    addLog('🔗 Connecting to signaling server...');
    signalingSocket = new WebSocket('ws://localhost:8080/ws/signal');

    signalingSocket.onopen = () => {
        addLog('✅ Connected to signaling server');
        updateStatus('Connected to server', '🟢');
    };

    signalingSocket.onmessage = async (event) => {
        const message = JSON.parse(event.data);
        addLog(`📨 Received: ${message.type}`);

        switch (message.type) {
            case 'user_id':
                currentUserId = message.userId;
                userIdDisplay.textContent = currentUserId;
                addLog('👤 Your ID: ' + currentUserId);
                break;

            case 'offer':
                await handleOffer(message);
                break;

            case 'answer':
                await handleAnswer(message);
                break;

            case 'ice_candidate':
                await handleIceCandidate(message);
                break;

            case 'error':
                addLog('⚠️ Server error: ' + message.message);
                updateStatus('Server error: ' + message.message, '🔴', true);
                break;

            default:
                addLog('❓ Unknown message: ' + message.type);
        }
    };

    signalingSocket.onerror = (error) => {
        addLog('❌ WebSocket error');
        updateStatus('Connection error', '🔴', true);
    };

    signalingSocket.onclose = () => {
        addLog('❌ Disconnected from server');
        updateStatus('Disconnected from server', '🔴', true);
    };
}

function sendSignalingMessage(type, data) {
    const message = {
        type: type,
        toUserId: remoteUserId,
        ...data
    };
    signalingSocket.send(JSON.stringify(message));
    addLog(`📤 Sent: ${type}`);
}

// ============================================================================
// WEBRTC PEER CONNECTION
// ============================================================================

function createPeerConnection() {
    addLog('🔌 Creating peer connection...');
    peerConnection = new RTCPeerConnection(iceServers);

    // Add local tracks
    localStream.getTracks().forEach(track => {
        peerConnection.addTrack(track, localStream);
        addLog(`📌 Added ${track.kind} track`);
    });

    // Handle remote stream
   peerConnection.ontrack = (event) => {
    addLog('📹 Received remote stream');
    remoteVideo.srcObject = event.streams[0];
    addLog('🎥 Remote video stream set: ' + event.streams[0].getTracks().length + ' tracks');
    
    // Hide the waiting overlay
    const noConnectionState = document.querySelector('.no-connection-state');
    if (noConnectionState) {
        noConnectionState.classList.add('hidden');
    }
};;

    // Connection state
    peerConnection.onconnectionstatechange = () => {
        const state = peerConnection.connectionState;
        addLog(`🔗 Connection state: ${state}`);

        if (state === 'connected') {
            updateStatus('✅ Connected! Video call active', '🟢');
            hangupBtn.disabled = false;
        } else if (state === 'failed' || state === 'disconnected') {
            updateStatus('❌ Connection failed', '🔴', true);
            resetCall();
        }
    };

    // ICE candidates
    peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
            addLog(`🌐 ICE candidate: ${event.candidate.candidate.split(' ')[0]}`);
            sendSignalingMessage('ice_candidate', {
                candidate: event.candidate.candidate,
                sdpMLineIndex: event.candidate.sdpMLineIndex,
                sdpMid: event.candidate.sdpMid
            });
        } else {
            addLog('✅ ICE gathering complete');
        }
    };

    addLog('✅ Peer connection created');
}

// ============================================================================
// SDP EXCHANGE
// ============================================================================

async function createAndSendOffer() {
    try {
        addLog('📝 Creating SDP offer...');
        const offer = await peerConnection.createOffer();
        await peerConnection.setLocalDescription(offer);
        addLog('✅ Local description set');

        sendSignalingMessage('offer', {
            sdp: offer.sdp
        });

        updateStatus('Offer sent, waiting for answer...', '⏳');

    } catch (error) {
        addLog('❌ Error creating offer: ' + error.message);
        updateStatus('Call failed', '🔴', true);
    }
}

async function handleOffer(message) {
    try {
        addLog('📥 Received offer from ' + message.fromUserId);
        remoteUserId = message.fromUserId;

        if (!peerConnection) {
            createPeerConnection();
        }

        const offer = new RTCSessionDescription({
            type: 'offer',
            sdp: message.sdp
        });
        await peerConnection.setRemoteDescription(offer);
        addLog('✅ Remote description set');

        addLog('📝 Creating SDP answer...');
        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);
        addLog('✅ Answer created');

        sendSignalingMessage('answer', {
            sdp: answer.sdp
        });

        updateStatus('Call connected!', '🟢');

    } catch (error) {
        addLog('❌ Error handling offer: ' + error.message);
    }
}

async function handleAnswer(message) {
    try {
        addLog('📥 Received answer from ' + message.fromUserId);

        const answer = new RTCSessionDescription({
            type: 'answer',
            sdp: message.sdp
        });
        await peerConnection.setRemoteDescription(answer);
        addLog('✅ Answer received');

        updateStatus('Call connected!', '🟢');

    } catch (error) {
        addLog('❌ Error handling answer: ' + error.message);
    }
}

// ============================================================================
// ICE CANDIDATES
// ============================================================================

async function handleIceCandidate(message) {
    try {
        if (message.candidate) {
            const candidate = new RTCIceCandidate({
                candidate: message.candidate,
                sdpMLineIndex: message.sdpMLineIndex,
                sdpMid: message.sdpMid
            });
            await peerConnection.addIceCandidate(candidate);
            addLog('✅ ICE candidate added');
        }
    } catch (error) {
        addLog('⚠️ Error adding ICE candidate');
    }
}

// ============================================================================
// CALL FLOW
// ============================================================================

async function initiateCall() {
    remoteUserId = remoteUserIdInput.value.trim();

    if (!remoteUserId) {
        alert('Please enter remote user ID');
        return;
    }

    if (!localStream) {
        alert('Please start camera first');
        return;
    }

    if (peerConnection) {
        addLog('⚠️ Call already in progress');
        return;
    }

    addLog(`📞 Initiating call to ${remoteUserId}`);
    updateStatus(`Calling ${remoteUserId}...`, '⏳');

    createPeerConnection();
    await createAndSendOffer();

    callBtn.disabled = true;
}

function hangup() {
    addLog('📞 Ending call...');
    updateStatus('Call ended', '⏳');

    if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
    }

    if (peerConnection) {
        peerConnection.close();
    }

    resetCall();
}

function resetCall() {
    peerConnection = null;
    remoteUserId = null;
    remoteVideo.srcObject = null;

    startBtn.disabled = false;
    callBtn.disabled = true;
    hangupBtn.disabled = true;
    remoteUserIdInput.value = '';
    
    updateStatus('Ready to connect', '🟡');
}

// ============================================================================
// EVENT LISTENERS
// ============================================================================

startBtn.addEventListener('click', startCamera);
callBtn.addEventListener('click', initiateCall);
hangupBtn.addEventListener('click', hangup);

// Enter key to call
remoteUserIdInput.addEventListener('keypress', (event) => {
    if (event.key === 'Enter' && !callBtn.disabled) {
        initiateCall();
    }
});

// ============================================================================
// INITIALIZATION
// ============================================================================

window.addEventListener('DOMContentLoaded', () => {
    addLog('🚀 Application loaded');
    updateStatus('Connecting to server...', '⏳');
    connectSignaling();
});

window.addEventListener('beforeunload', () => {
    if (peerConnection && peerConnection.connectionState === 'connected') {
        hangup();
    }
});