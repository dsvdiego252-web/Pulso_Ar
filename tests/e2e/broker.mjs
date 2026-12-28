// Servidor MQTT local sobre WebSocket para os testes: node tests/e2e/broker.mjs 9020
import { createServer } from 'node:http';
import * as aedes from 'aedes';
import { WebSocketServer, createWebSocketStream } from 'ws';

const broker = await aedes.Aedes.createBroker();
const http = createServer().listen(Number(process.argv[2]), '0.0.0.0');
new WebSocketServer({ server: http, handleProtocols: () => 'mqtt' }).on('connection', ws => {
  const stream = createWebSocketStream(ws);
  stream.on('error', () => {});
  broker.handle(stream);
});
