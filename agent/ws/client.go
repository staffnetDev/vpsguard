package ws

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/gorilla/websocket"
	"vpsguard-agent/version"
)

// normalizeWSURL converts any panel_url format to a proper WebSocket endpoint.
// Accepts: "http://host", "http://host/ws/agent", "ws://host/ws/agent"
func normalizeWSURL(raw string) string {
	u := strings.TrimRight(raw, "/")
	// Ensure the path ends with /ws/agent
	if !strings.HasSuffix(u, "/ws/agent") {
		u = strings.TrimSuffix(u, "/ws") + "/ws/agent"
	}
	// Convert http→ws scheme
	if strings.HasPrefix(u, "http://") {
		return "ws://" + u[7:]
	}
	if strings.HasPrefix(u, "https://") {
		return "wss://" + u[8:]
	}
	return u
}

type Message struct {
	Type      string          `json:"type"`
	AgentID   string          `json:"agent_id,omitempty"`
	Token     string          `json:"token,omitempty"`
	Version   string          `json:"version,omitempty"`
	Metrics   json.RawMessage `json:"metrics,omitempty"`
	CommandID string          `json:"command_id,omitempty"`
	Output    string          `json:"output,omitempty"`
	ExitCode  int             `json:"exit_code"`
	Command   string          `json:"command,omitempty"`
	Services  json.RawMessage `json:"services,omitempty"`
}

type CommandCallback func(commandID, command string)

type Client struct {
	url      string
	token    string
	agentID  string
	conn     *websocket.Conn
	dialer   *websocket.Dialer
	sendCh   chan []byte
	doneCh   chan struct{}
	onCmd    CommandCallback
	reconnect bool
}

func NewClient(url, token, agentID string, onCmd CommandCallback) *Client {
	return &Client{
		url:     normalizeWSURL(url),
		token:   token,
		agentID: agentID,
		dialer: &websocket.Dialer{
			HandshakeTimeout: 10 * time.Second,
			Proxy:            http.ProxyFromEnvironment,
		},
		sendCh: make(chan []byte, 64),
		doneCh: make(chan struct{}),
		onCmd:  onCmd,
	}
}

func (c *Client) Connect(ctx context.Context) error {
	header := http.Header{}
	header.Set("Authorization", "Bearer "+c.token)

	conn, _, err := c.dialer.Dial(c.url, header)
	if err != nil {
		return fmt.Errorf("websocket dial: %w", err)
	}
	c.conn = conn
	c.reconnect = true

	slog.Info("connected to panel", "url", c.url)

	// Send register
	reg := Message{
		Type:    "register",
		AgentID: c.agentID,
		Token:   c.token,
		Version: version.Version,
	}
	data, _ := json.Marshal(reg)
	if err := conn.WriteMessage(websocket.TextMessage, data); err != nil {
		return fmt.Errorf("send register: %w", err)
	}

	go c.readLoop(conn)
	go c.writeLoop(conn)
	go c.pingLoop(conn)

	return nil
}

func (c *Client) readLoop(conn *websocket.Conn) {
	defer conn.Close()
	for {
		_, data, err := conn.ReadMessage()
		if err != nil {
			if c.reconnect {
				slog.Error("read error, reconnecting", "error", err)
				c.reconnectWithBackoff()
			}
			return
		}

		var msg Message
		if err := json.Unmarshal(data, &msg); err != nil {
			slog.Error("invalid message", "error", err)
			continue
		}

		switch msg.Type {
		case "exec":
			if c.onCmd != nil && msg.CommandID != "" {
				c.onCmd(msg.CommandID, msg.Command)
			}
		case "ping":
			pong := Message{Type: "pong"}
			pongData, _ := json.Marshal(pong)
			c.sendCh <- pongData
		}
	}
}

func (c *Client) writeLoop(conn *websocket.Conn) {
	for data := range c.sendCh {
		if err := conn.WriteMessage(websocket.TextMessage, data); err != nil {
			slog.Error("write error", "error", err)
			return
		}
	}
}

func (c *Client) pingLoop(conn *websocket.Conn) {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for range ticker.C {
		ping := Message{Type: "ping"}
		data, _ := json.Marshal(ping)
		select {
		case c.sendCh <- data:
		default:
		}
	}
}

func (c *Client) Send(msg Message) {
	data, err := json.Marshal(msg)
	if err != nil {
		slog.Error("marshal message", "error", err)
		return
	}
	select {
	case c.sendCh <- data:
	default:
		slog.Warn("send channel full, dropping message")
	}
}

func (c *Client) reconnectWithBackoff() {
	backoff := 1 * time.Second
	maxBackoff := 60 * time.Second

	for i := 0; ; i++ {
		time.Sleep(backoff)

		header := http.Header{}
		header.Set("Authorization", "Bearer "+c.token)

		conn, _, err := c.dialer.Dial(c.url, header)
		if err != nil {
			slog.Warn("reconnect failed", "attempt", i+1, "error", err)
			backoff *= 2
			if backoff > maxBackoff {
				backoff = maxBackoff
			}
			continue
		}

		c.conn = conn
		slog.Info("reconnected to panel", "url", c.url)

		reg := Message{
			Type:    "register",
			AgentID: c.agentID,
			Token:   c.token,
			Version: version.Version,
		}
		data, _ := json.Marshal(reg)
		conn.WriteMessage(websocket.TextMessage, data)

		go c.readLoop(conn)
		go c.writeLoop(conn)
		go c.pingLoop(conn)
		return
	}
}

func (c *Client) Close() {
	c.reconnect = false
	if c.conn != nil {
		c.conn.Close()
	}
	close(c.doneCh)
}
