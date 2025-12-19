package com.webrtc.app.signaling.config;

import java.io.IOException;
import java.util.HashMap;
import java.util.Map;

import org.springframework.stereotype.Component;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;


@Component
public class SignalingHandler  extends TextWebSocketHandler{


 private static final Map<String, WebSocketSession> users = new HashMap<>();

 public static final ObjectMapper objectMapper = new ObjectMapper();


    @Override
    public void afterConnectionEstablished(WebSocketSession session) throws Exception {
        
        String userId = session.getId();
        users.put(userId, session);
          
        System.out.println("[✅ USER CONNECTED] ID: " + userId);
        System.out.println("[📊 ACTIVE USERS] Total: " + users.size()); 
        
        ObjectNode welcomeMsg = objectMapper.createObjectNode();

        welcomeMsg.put("type", "user_id");
        welcomeMsg.put("userId", userId);

        // Send welcome message
        try {
            session.sendMessage(new TextMessage(objectMapper.writeValueAsString(welcomeMsg)));
        } catch (IOException e) {
            System.out.println("[❌ ERROR] Failed to send welcome message: " + e.getMessage());
        }
    }

     @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
        String payload = message.getPayload();
        String fromUserId = session.getId();

        try {
            // Parse JSON using Jackson - returns JsonNode (null-safe)
            JsonNode msg = objectMapper.readTree(payload);

            // Validate required fields exist
            if (msg == null || !msg.has("type") || !msg.has("toUserId")) {
                System.out.println("[❌ ERROR] Invalid message: missing 'type' or 'toUserId'");
                sendErrorMessage(session, "Message must contain 'type' and 'toUserId'");
                return;
            }

            // Extract values safely (won't throw error if missing)
            String type = msg.get("type").asText();
            String toUserId = msg.get("toUserId").asText();

            // Validate fields are not empty
            if (type.isEmpty() || toUserId.isEmpty()) {
                System.out.println("[❌ ERROR] Empty 'type' or 'toUserId'");
                sendErrorMessage(session, "'type' and 'toUserId' cannot be empty");
                return;
            }

            System.out.println("[📨 MESSAGE] From: " + fromUserId + " | To: " + toUserId + " | Type: " + type);

            // Check if recipient exists
            WebSocketSession toSession = users.get(toUserId);
            if (toSession == null) {
                System.out.println("[❌ ERROR] User " + toUserId + " not found!");
                sendErrorMessage(session, "User " + toUserId + " not found");
                return;
            }

            // Check if recipient is still connected
            if (!toSession.isOpen()) {
                System.out.println("[❌ ERROR] User " + toUserId + " is disconnected!");
                users.remove(toUserId);
                sendErrorMessage(session, "User " + toUserId + " is disconnected");
                return;
            }

            // Convert JsonNode back to ObjectNode to add properties
            ObjectNode messageToSend = objectMapper.convertValue(msg, ObjectNode.class);
            messageToSend.put("fromUserId", fromUserId);
            messageToSend.put("timestamp", System.currentTimeMillis());

            // Forward message to recipient
            try {
                toSession.sendMessage(new TextMessage(objectMapper.writeValueAsString(messageToSend)));
                System.out.println("[✔️ FORWARDED] Message sent successfully");
            } catch (IOException e) {
                System.out.println("[❌ ERROR] Failed to send message to " + toUserId + ": " + e.getMessage());
                users.remove(toUserId); // Remove disconnected user
            }

        } catch (Exception e) {
            System.out.println("[❌ ERROR] Exception in handleTextMessage: " + e.getMessage());
            e.printStackTrace();
            try {
                sendErrorMessage(session, "Server error: " + e.getMessage());
            } catch (Exception ignored) {
                // Session might be closed
            }
        }
    }

      private void sendErrorMessage(WebSocketSession session, String errorMessage) throws IOException {
        if (session != null && session.isOpen()) {
            ObjectNode errorMsg = objectMapper.createObjectNode();
            errorMsg.put("type", "error");
            errorMsg.put("message", errorMessage);
            errorMsg.put("timestamp", System.currentTimeMillis());

            try {
                session.sendMessage(new TextMessage(objectMapper.writeValueAsString(errorMsg)));
            } catch (IOException e) {
                System.out.println("[❌ ERROR] Failed to send error message: " + e.getMessage());
            }
        }
    }

    /**
     * Called when a user disconnects
     */
    @Override
    public void afterConnectionClosed(WebSocketSession session, org.springframework.web.socket.CloseStatus status) throws Exception {
        String userId = session.getId();
        users.remove(userId);
        
        System.out.println("[❌ USER DISCONNECTED] ID: " + userId);
        System.out.println("[📊 ACTIVE USERS] Total: " + users.size());
        System.out.println("[ℹ️ CLOSE STATUS] Code: " + status.getCode() + " | Reason: " + status.getReason());
    }

    /**
     * Called when there's a transport error
     */
    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) throws Exception {
        String userId = session.getId();
        System.out.println("[⚠️ TRANSPORT ERROR] ID: " + userId);
        System.out.println("[⚠️ ERROR MESSAGE] " + exception.getMessage());
        exception.printStackTrace();
        
        // Clean up
        users.remove(userId);
    }
}