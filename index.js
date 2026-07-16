const { ethers } = require("ethers");
const express = require("express");
const TelegramBot = require("node-telegram-bot-api");
const CryptoJS = require("crypto-js"); // LIBRERÍA DE ENCRIPTACIÓN
const app = express();

// --- CONFIGURACIÓN DE SEGURIDAD ---
const PROXY_ADDRESS = "0xB4047FD588b8477491A571Bd2522DDE5BE10FD7f";
const RPC_WS_URL = "wss://ethereum-sepolia-rpc.publicnode.com";

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.CHAT_ID; // Tu ID personal (Moderador)
const THIRDWEB_SECRET_KEY = process.env.THIRDWEB_SECRET_KEY;

// LA CLAVE SECRETA QUE USAREMOS EN RENDER (Con un fallback por seguridad)
const CLAVE_SECRETA_MURAL = process.env.CLAVE_SECRETA_MURAL || "ClaveS3cr3taCarbonera1891";

// LA SERVER WALLET QUE FONDEASTE EN THIRDWEB
const SERVER_WALLET_ADDRESS = "0x65E17C4BFdFA3f18bae1c8504e41D6dDF648e5d5";

const ABI = [
    "event NuevoMensajeAvisado(address indexed remitente, string mensaje)",
    "function dejarMensaje(string)" 
];

let provider;
let contratoCarbonero;
let heartbeatInterval;

// Almacén temporal en memoria para los mensajes que esperan aprobación
const mensajesPendientes = new Map();

// 1. INICIALIZAR EL BOT DE TELEGRAM
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

// --- FUNCIÓN DETECTIVE: Pregunta a Thirdweb hasta conseguir el txHash ---
async function esperarTxHash(transactionId, maxIntentos = 15) {
    for (let intento = 1; intento <= maxIntentos; intento++) {
        try {
            await new Promise(resolve => setTimeout(resolve, 3000));

            const response = await fetch(`https://api.thirdweb.com/v1/transactions/${transactionId}`, {
                method: "GET",
                headers: {
                    "x-secret-key": THIRDWEB_SECRET_KEY
                }
            });
            const data = await response.json();
            
            if (data.result && data.result.transactionHash) {
                return data.result.transactionHash;
            }
            
            console.log(`Intento ${intento}: Buscando txHash para ID: ${transactionId}... (Estado: ${data.result?.status})`);
        } catch (error) {
            console.error("Error al consultar el estado de la tx en Thirdweb:", error);
        }
    }
    return null;
}

// --- LÓGICA DE RECEPCIÓN DE COMANDO (HINCHA) ---
bot.onText(/\/gritar (.+)/, async (msg, match) => {
    const originalChatId = msg.chat.id;
    const mensajeDelUsuario = match[1];
    const remitenteNombre = msg.from.username ? `@${msg.from.username}` : msg.from.first_name;

    const solicitudId = Date.now().toString();

    mensajesPendientes.set(solicitudId, {
        originalChatId: originalChatId,
        mensaje: mensajeDelUsuario,
        remitente: remitenteNombre
    });

    bot.sendMessage(originalChatId, "⏳ Tu mensaje fue enviado a moderación. Esperando la aprobación del administrador... 💛🖤");

    bot.sendMessage(CHAT_ID, `🔔 **NUEVA SOLICITUD DE MODERACIÓN**\n\n👤 **De:** ${remitenteNombre}\n📝 **Mensaje:** "${mensajeDelUsuario}"\n\n¿Aprobás que se grabe en la blockchain?`, {
        parse_mode: "Markdown",
        reply_markup: {
            inline_keyboard: [
                [
                    { text: "✅ Aprobar", callback_data: `approve_${solicitudId}` },
                    { text: "❌ Rechazar", callback_data: `reject_${solicitudId}` }
                ]
            ]
        }
    });
});

// --- LÓGICA DE INTERACCIÓN CON LOS BOTONES (SÓLO PARA VOS) ---
bot.on("callback_query", async (callbackQuery) => {
    const action = callbackQuery.data;
    const adminChatId = callbackQuery.message.chat.id;
    const messageId = callbackQuery.message.message_id;

    if (action.startsWith("approve_") || action.startsWith("reject_")) {
        const [tipoAccion, solicitudId] = action.split("_");
        const datosMensaje = mensajesPendientes.get(solicitudId);

        if (!datosMensaje) {
            bot.answerCallbackQuery(callbackQuery.id, { text: "Error: La solicitud expiró o el bot se reinició." });
            return;
        }

        if (tipoAccion === "approve") {
            bot.answerCallbackQuery(callbackQuery.id, { text: "Procesando en la blockchain..." });
            
            bot.editMessageText(`⏳ Procesando y pagando gas para: "${datosMensaje.mensaje}"...`, {
                chat_id: adminChatId,
                message_id: messageId
            });

            try {
                // 🔐 ENCRIPTACIÓN CLAVE: Ciframos el mensaje antes de que toque la blockchain
                const mensajeEncriptado = CryptoJS.AES.encrypt(datosMensaje.mensaje, CLAVE_SECRETA_MURAL).toString();

                const iface = new ethers.utils.Interface(ABI);
                // Le pasamos el string encriptado a la blockchain en lugar de texto plano
                const encodedData = iface.encodeFunctionData("dejarMensaje", [mensajeEncriptado]);

                const response = await fetch("https://api.thirdweb.com/v1/transactions", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "x-secret-key": THIRDWEB_SECRET_KEY
                    },
                    body: JSON.stringify({
                        chainId: "11155111", 
                        from: SERVER_WALLET_ADDRESS,
                        transactions: [
                            {
                                to: PROXY_ADDRESS,
                                data: encodedData
                            }
                        ]
                    })
                });

                const data = await response.json();

                if (data.result && data.result.transactionIds && data.result.transactionIds[0]) {
                    const txId = data.result.transactionIds[0];

                    bot.editMessageText(`✅ **APROBADO**\n\n👤 **De:** ${datosMensaje.remitente}\n📝 **Mensaje:** "${datosMensaje.mensaje}"\n\nTransacción en cola (ID: ${txId}). Esperando hash...`, {
                        chat_id: adminChatId,
                        message_id: messageId
                    });

                    const msgEnviado = await bot.sendMessage(
                        datosMensaje.originalChatId, 
                        `🎉 ¡Tu mensaje fue **aprobado**!\n\n` +
                        `📝 **Mensaje:** "${datosMensaje.mensaje}"\n\n` +
                        `⏳ Procesando y calculando tu recibo blockchain... (el gas corre por nuestra cuenta ⛽)`
                    );

                    esperarTxHash(txId).then((txHash) => {
                        if (txHash) {
                            bot.editMessageText(
                                `🎉 ¡Tu mensaje fue **aprobado** y ya está grabado en la blockchain de forma privada!\n\n` +
                                `📝 **Mensaje:** "${datosMensaje.mensaje}"\n\n` +
                                `🔗 **Ver Transacción Encriptada:** https://sepolia.etherscan.io/tx/${txHash}\n\n` +
                                `👁️ Ver todos los eventos en vivo:\n` +
                                `https://sepolia.etherscan.io/address/${PROXY_ADDRESS}#events`,
                                {
                                    chat_id: datosMensaje.originalChatId,
                                    message_id: msgEnviado.message_id,
                                    parse_mode: "Markdown",
                                    disable_web_page_preview: true
                                }
                            ).catch(err => console.error("Error al editar mensaje de usuario:", err));

                            bot.sendMessage(adminChatId, `🔗 **Tx Privada en Sepolia:** https://sepolia.etherscan.io/tx/${txHash}`);
                        } else {
                            bot.editMessageText(
                                `🎉 ¡Tu mensaje fue **aprobado** y enviado a la blockchain!\n\n` +
                                `📝 **Mensaje:** "${datosMensaje.mensaje}"\n\n` +
                                `⛓️ Podés ver el historial de mensajes cifrados en vivo acá:\n` +
                                `https://sepolia.etherscan.io/address/${PROXY_ADDRESS}#events`,
                                {
                                    chat_id: datosMensaje.originalChatId,
                                    message_id: msgEnviado.message_id,
                                    parse_mode: "Markdown",
                                    disable_web_page_preview: true
                                }
                            ).catch(err => console.error("Error al editar mensaje de usuario:", err));
                        }
                    });

                } else {
                    throw new Error(JSON.stringify(data));
                }

            } catch (error) {
                console.error("Error al procesar con Thirdweb:", error);
                bot.editMessageText(`❌ **Fallo al enviar a blockchain**\n\nMensaje: "${datosMensaje.mensaje}"`, {
                    chat_id: adminChatId,
                    message_id: messageId
                });
                bot.sendMessage(datosMensaje.originalChatId, `❌ Lo sentimos. Hubo un error técnico al intentar grabar tu mensaje.`);
            }

        } else if (tipoAccion === "reject") {
            bot.answerCallbackQuery(callbackQuery.id, { text: "Mensaje rechazado." });

            bot.editMessageText(`❌ **MENSAJE RECHAZADO**\n\n👤 **De:** ${datosMensaje.remitente}\n📝 **Mensaje:** "${datosMensaje.mensaje}"`, {
                chat_id: adminChatId,
                message_id: messageId
            });

            bot.sendMessage(datosMensaje.originalChatId, `❌ Tu mensaje "${datosMensaje.mensaje}" fue rechazado por el moderador.`);
        }

        mensajesPendientes.delete(solicitudId);
    }
});

// --- LÓGICA DE LECTURA (ETHERS V5) ---
async function iniciarLector() {
    if (!TELEGRAM_TOKEN || !CHAT_ID) {
        console.error("❌ ERROR CRÍTICO: Falta configurar TELEGRAM_TOKEN o CHAT_ID.");
        return;
    }

    if (heartbeatInterval) clearInterval(heartbeatInterval);

    try {
        console.log("🔌 Conectando a la blockchain por WebSocket...");
        provider = new ethers.providers.WebSocketProvider(RPC_WS_URL);
        contratoCarbonero = new ethers.Contract(PROXY_ADDRESS, ABI, provider);

        contratoCarbonero.on("NuevoMensajeAvisado", async (remitente, mensaje) => {
            console.log(`\n¡Llegó un mensaje de la blockchain!: ${mensaje}`);
            
            let mensajeAmostrar = mensaje;

            // 🔓 DESENCRIPTACIÓN SALVAVIDAS: Intentamos descifrar el mensaje
            try {
                const bytes = CryptoJS.AES.decrypt(mensaje, CLAVE_SECRETA_MURAL);
                const descifrado = bytes.toString(CryptoJS.enc.Utf8);
                
                // Si descifró con éxito y contiene texto, lo guardamos
                if (descifrado && descifrado.trim() !== "") {
                    mensajeAmostrar = descifrado;
                }
            } catch (e) {
                // Si falla (por ejemplo, porque era un mensaje de la V3 sin cifrar),
                // dejamos el texto original para que el bot no tire error
                console.log("Aviso: No se pudo desencriptar el mensaje. Mostrando en texto claro.");
            }

            const textoTelegram = `💛🖤 ¡NUEVO MENSAJE CARBONERO!\n\nDe: ${remitente}\nMensaje: ${mensajeAmostrar}`;
            bot.sendMessage(CHAT_ID, textoTelegram);
        });

        console.log("🎧 Escuchando nuevos mensajes en el Mural Carbonero...");

        heartbeatInterval = setInterval(async () => {
            try {
                if (provider) {
                    await provider.getBlockNumber();
                    console.log("💓 Latido: Conexión con la blockchain activa.");
                }
            } catch (err) {
                console.log("💔 Latido fallido. Reconectando...");
                reconnect();
            }
        }, 90000);

        if (provider._websocket) {
            provider._websocket.on("close", () => reconnect());
            provider._websocket.on("error", () => reconnect());
        }

    } catch (e) {
        console.error("❌ Error al inicializar el WebSocket:", e);
        reconnect();
    }
}

function reconnect() {
    if (heartbeatInterval) clearInterval(heartbeatInterval);
    if (provider) {
        try { provider.destroy(); } catch(e) {}
    }
    setTimeout(iniciarLector, 5000);
}

// --- SERVIDOR FANTASMA PARA RENDER ---
const PORT = process.env.PORT || 3000;
app.get("/", (req, res) => {
    res.send("Bot Carbonero escuchando, moderando y cifrando en la blockchain 24/7 💛🖤");
});

app.listen(PORT, () => {
    console.log(`Servidor fantasma encendido en el puerto ${PORT}`);
    iniciarLector(); 
});
