"use client";

/**
 * Strings for the downloadable build's activation screen.
 *
 * Its own dictionary, like the rest: these three screens' worth of text
 * must not be downloaded by every visitor to the landing page.
 */

import { registerMessages } from "./i18n";

registerMessages({
  es: {
    "local.activate.title": "Activar Radiogenia local",
    "local.activate.intro": "Esta copia funciona sin conexión. Pegue la licencia que recibió al comprar la versión local para empezar a usarla.",
    "local.activate.where": "La encontrará en su cuenta de radiogen.ai, en Versión local, y en el correo de compra.",
    "local.activate.label": "Licencia",
    "local.activate.placeholder": "Pegue aquí la licencia completa",
    "local.activate.submit": "Activar",
    "local.activate.working": "Comprobando…",
    "local.activate.ok": "Licencia activada. Abriendo Radiogenia…",
    "local.activate.offline_note": "La comprobación se hace en este ordenador. No se envía nada a internet.",
    "local.activate.error.malformed": "Esa licencia no se puede leer. Cópiela completa, sin espacios ni saltos de línea.",
    "local.activate.error.bad-signature": "Esa licencia no es válida para Radiogenia.",
    "local.activate.error.expired": "Su licencia ha caducado. Renueve la suscripción en radiogen.ai y descargue una nueva.",
    "local.activate.error.no-key": "Esta instalación está incompleta y no puede comprobar licencias. Vuelva a instalar Radiogenia local.",
    "local.activate.error.save": "No se pudo guardar la licencia en este ordenador.",
  },
  en: {
    "local.activate.title": "Activate Radiogenia local",
    "local.activate.intro": "This copy works offline. Paste the licence you received when you bought the local version to start using it.",
    "local.activate.where": "You will find it in your radiogen.ai account, under Local version, and in your purchase email.",
    "local.activate.label": "Licence",
    "local.activate.placeholder": "Paste the full licence here",
    "local.activate.submit": "Activate",
    "local.activate.working": "Checking…",
    "local.activate.ok": "Licence activated. Opening Radiogenia…",
    "local.activate.offline_note": "The check runs on this computer. Nothing is sent to the internet.",
    "local.activate.error.malformed": "That licence cannot be read. Copy it in full, with no spaces or line breaks.",
    "local.activate.error.bad-signature": "That licence is not valid for Radiogenia.",
    "local.activate.error.expired": "Your licence has expired. Renew your subscription at radiogen.ai and download a new one.",
    "local.activate.error.no-key": "This installation is incomplete and cannot check licences. Please reinstall Radiogenia local.",
    "local.activate.error.save": "The licence could not be saved on this computer.",
  },
  pt: {
    "local.activate.title": "Ativar Radiogenia local",
    "local.activate.intro": "Esta cópia funciona sem conexão. Cole a licença que recebeu ao comprar a versão local para começar a usá-la.",
    "local.activate.where": "Você a encontrará na sua conta em radiogen.ai, em Versão local, e no e-mail da compra.",
    "local.activate.label": "Licença",
    "local.activate.placeholder": "Cole aqui a licença completa",
    "local.activate.submit": "Ativar",
    "local.activate.working": "Verificando…",
    "local.activate.ok": "Licença ativada. Abrindo o Radiogenia…",
    "local.activate.offline_note": "A verificação é feita neste computador. Nada é enviado para a internet.",
    "local.activate.error.malformed": "Essa licença não pode ser lida. Copie-a por completo, sem espaços nem quebras de linha.",
    "local.activate.error.bad-signature": "Essa licença não é válida para o Radiogenia.",
    "local.activate.error.expired": "Sua licença expirou. Renove a assinatura em radiogen.ai e baixe uma nova.",
    "local.activate.error.no-key": "Esta instalação está incompleta e não pode verificar licenças. Reinstale o Radiogenia local.",
    "local.activate.error.save": "Não foi possível salvar a licença neste computador.",
  },
});
