/**
 * El informe de la versión descargable, con las reglas cumplidas por código.
 *
 * El producto ya tiene escritas sus reglas en los prompts: "NUNCA fuerces
 * un hallazgo en una sección anatómica incorrecta", "CADA hallazgo del
 * dictado DEBE aparecer", "describe, no diagnostiques". Los modelos de la
 * nube las cumplen. El modelo de 4B que corre en un portátil, no: en la
 * primera prueba real con un radiólogo convirtió "quistes renales" y
 * "lesión adrenal izquierda" en "lesión renal izquierda", inventó una
 * sección "Pulmón" que la plantilla no tiene, escribió "nódulo adrenal
 * sospechoso de malignidad" sin que nadie lo hubiera dicho, y dejó fuera
 * de la conclusión el engrosamiento colónico que infiltra el omento — el
 * hallazgo más grave del estudio.
 *
 * Así que aquí esas reglas no se le piden al modelo: se hacen cumplir.
 *
 *  - Hallazgos (modos solo dictado, estructurado y solo hallazgos): cada
 *    frase dictada va a la sección de su órgano, con las palabras del
 *    radiólogo. Lo que no encaja en ninguna va a "Otros hallazgos". Sin
 *    modelo, así que además es instantáneo.
 *  - Conclusión: la redacta el modelo y luego se ancla al dictado. Un
 *    punto que añade interpretación no dictada, o que cambia el hallazgo
 *    ("lesión" → "nódulo"), se sustituye por lo dictado. Un hallazgo
 *    patológico que no aparece se añade. Y se ordena por gravedad.
 *
 * Todo es determinista y está cubierto por tests con el caso real.
 */

import { detectDiagnoses } from "./diagnosis-detect";
import { getDefaultsForModality } from "./normality-defaults";
import { translateSectionLabel } from "./section-translate";
import type { OutputLanguage } from "./types";

/* ── Texto ───────────────────────────────────────────────────────────── */

/** Minúsculas y sin tildes, para comparar sin depender de cómo se escribió. */
export function plegar(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Mayúscula inicial, punto final, espacios limpios. Nada más: es su texto. */
export function pulir(frase: string): string {
  const t = frase.replace(/\s+/g, " ").trim().replace(/[.;,\s]+$/, "");
  if (!t) return "";
  return t.charAt(0).toUpperCase() + t.slice(1) + ".";
}

/** Separa un dictado en frases: por líneas y por punto seguido. */
export function partirFrases(dictado: string): string[] {
  return dictado
    .split(/\n+|(?<=[.;])\s+(?=[A-ZÁÉÍÓÚÑa-záéíóúñ¿])/)
    // Solo la viñeta o el número de lista ("1.", "2)", "- "): una frase
    // que empieza por una medida ("12 mm…") conserva su número.
    .map((s) => s.replace(/^\s*(?:[-•*]+|\d{1,2}[.)](?!\d))\s*/, "").trim())
    .filter((s) => s.replace(/[.;,\s]/g, "").length > 1);
}

/* ── Anatomía ────────────────────────────────────────────────────────── */

/**
 * Órganos: cómo se dicen en el dictado (`es`) y cómo se llaman las
 * secciones de las plantillas (`sec`, en inglés, que es como están las
 * claves). Las expresiones se aplican sobre texto plegado.
 *
 * Detalles que importan y no se ven:
 *  - "suprarrenal" y "adrenal" contienen "renal". Por eso el riñón exige
 *    que "renal" empiece palabra: si no, una lesión adrenal acabaría en
 *    la sección de riñones, que es exactamente el error que se vio.
 *  - "vesícula" (biliar) y "vesical" (vejiga) comparten raíz: se separan.
 */
const ORGANOS: { id: string; es: RegExp; sec: RegExp; region: "abd" | "tor" | "cab" | "otro"; manda?: boolean; generico?: boolean }[] = [
  // "manda": decide la sección aunque no sea lo primero que se dice. En
  // "adenopatías axilares" el sitio es la axila, no los ganglios del
  // mediastino.
  { id: "pared", es: /(?<![a-z])axil|pared toracic|partes blandas|subcutan|(?<![a-z])mama(?![a-z])|mamari/, sec: /axil|wall|soft tissue/, region: "otro", manda: true },
  { id: "ventriculos", es: /ventricul(?!o (izquierdo|derecho))|hidrocefal|linea media/, sec: /ventric|midline/, region: "cab" },
  { id: "cerebro", es: /lesion ocupante de espacio|(lobulo|region|infarto|hematoma|contusion|lesion)[^.]{0,30}(frontal|parietal|temporal|occipital)|frontoparietal|temporoparietal|parietooccipital|lacunar|intracran|cerebr|encefal|supratentor|infratentor|fosa posterior|cerebel|ventricul|linea media|hemisferi|lobulo (frontal|parietal|temporal|occipital)|ganglios basales|sustancia blanca|isquemi[ac] (aguda|cronica|cerebral)|hematoma (sub|epi)dural|hemorragia subaracn/, sec: /brain|cerebr|supratentor|infratentor|ventric|intracran|encephal/, region: "cab" },
  { id: "senos", es: /senos? (maxilar|frontal|esfenoid|etmoid|paranasal)|paranasal|sinusal|sinusitis|mastoid|celdillas etmoid/, sec: /sinus|paranasal/, region: "cab" },
  { id: "craneo", es: /craneo|calota|craneal(?!es)|boveda/, sec: /skull|cran|calvar/, region: "cab" },
  { id: "cuello", es: /cervical(es)?(?! (vertebr|column))|laterocervical|submandib|yugul|parotid|supraclavic/, sec: /cervical|neck/, region: "cab" },
  { id: "mediastino", es: /hili|mediastin|subcarin|paratraque|prevascular|aortopulmon|paraesofag/, sec: /mediastin|hilar|(?<![a-z])hila(?![a-z])/, region: "tor" },
  { id: "suprarrenal", es: /suprarrenal|adrenal/, sec: /adrenal/, region: "abd" },
  { id: "rinon", es: /(?<![a-z])renal|rinon|ureter|pielocalic|hidronefros|nefro/, sec: /kidney|(?<![a-z])renal|ureter/, region: "abd" },
  { id: "higado", es: /hepat|higado/, sec: /liver|(?<![a-z])hepat(?!ic artery)/, region: "abd" },
  { id: "porta", es: /(?<![a-z])porta(?![a-z])|portal|arteria hepatica/, sec: /portal/, region: "abd" },
  { id: "biliar", es: /vesicula|biliar|coledoc|colelit|colecist|cistico/, sec: /gallbladder|bile|biliar/, region: "abd" },
  { id: "bazo", es: /(?<![a-z])bazo|esplen/, sec: /spleen|splen/, region: "abd" },
  { id: "pancreas", es: /pancrea|wirsung/, sec: /pancrea/, region: "abd" },
  { id: "vejiga", es: /vejiga|vesical(?!a)/, sec: /bladder/, region: "abd" },
  { id: "intestino", es: /hiato|hiatal|colect|gastrect|sigmoidect|anastomo|ostom|colon|colonic|intestin|ileo|ileal|yeyun|duoden|sigma|(?<![a-z])recto|rectal|apendic|ciego|cecal|gastr|estomag|diverticul/, sec: /bowel|stomach|colon|intestin|gastro/, region: "abd" },
  { id: "peritoneo", es: /periton|ascitis|liquido libre|omento|epiplon|mesenter|coleccion/, sec: /periton/, region: "abd" },
  // Genérico: "adenopatías" solo dice QUÉ; el adjetivo dice DÓNDE
  // ("hiliares", "axilares", "cervicales"), y eso decide la sección.
  { id: "ganglios", es: /adenopat|ganglio(?!s? basal)/, sec: /lymph|node|mediastin|periton/, region: "otro", generico: true },
  { id: "pelvis", es: /uter|ovari|anex|prostat|seminal|endometr|vagin/, sec: /pelvi|uter|ovar|prostat|adnex/, region: "abd" },
  { id: "arteria-pulmonar", es: /arterias? pulmonar|tronco pulmonar|tromboembol|(?<![a-z])tep(?![a-z])/, sec: /pulmonary arter/, region: "tor" },
  { id: "aorta", es: /aort|iliac|aneurism/, sec: /aort|iliac|vascul|vessel/, region: "otro" },
  { id: "pericardio", es: /pericard/, sec: /pericard/, region: "tor" },
  { id: "corazon", es: /cavidades (derechas|izquierdas|cardiacas)|sobrecarga (de cavidades|derecha|ventricular)|pericard|cardi|corazon|auricul|ventriculo (izquierdo|derecho)|coronari/, sec: /heart|pericard|cardi/, region: "tor" },
  { id: "tiroides", es: /tiroid|bocio/, sec: /thyroid/, region: "otro" },
  { id: "esofago", es: /esofag|hiato|hiatal/, sec: /esophag|oesophag/, region: "tor" },
  { id: "via-aerea", es: /traque|bronqu/, sec: /trache|bronch/, region: "tor" },
  { id: "pleura", es: /pleur|neumotor/, sec: /pleur/, region: "tor" },
  { id: "diafragma", es: /diafragm/, sec: /diaphragm/, region: "tor" },
  { id: "hueso", es: /(?<![a-z])ose[oa]s?(?![a-z])|vertebr|hueso|litic|blastic|fractur|espondil|costill|costal|sacro|esternon/, sec: /bone|(?<![a-z])osseous|skelet|spine|(?<![a-z])vertebra(e|l bod)|(?<![a-z])ribs?(?![a-z])/, region: "otro" },
  { id: "torax", es: /pulmon|lobulo (superior|medio|inferior)|lingula|vidrio deslustrado|consolidac|atelect|enfisem|bronquiectas/, sec: /lung|thorax|chest(?! wall)/, region: "tor" },
];

interface Organo { id: string; pos: number }

/** Órganos que menciona un texto, en el orden en que aparecen. */
export function organos(texto: string): Organo[] {
  const t = plegar(texto);
  const out: Organo[] = [];
  for (const o of ORGANOS) {
    const m = o.es.exec(t);
    if (m) out.push({ id: o.id, pos: o.manda ? -1 : o.generico ? 1e6 + m.index : m.index });
  }
  return out.sort((a, b) => a.pos - b.pos);
}

/* ── El hallazgo ─────────────────────────────────────────────────────── */

/**
 * El sustantivo que dice QUÉ es el hallazgo. Cambiarlo es cambiar el
 * hallazgo: una "lesión" no es un "nódulo", un "quiste" no es una
 * "lesión". El modelo lo hacía al reescribir.
 */
const NUCLEOS = /(lesion|nodul|masa|quist|engros|adenopat|calcific|litiasis|calculo|coleccion|absceso|derrame|dilatac|estenos|aneurism|tromb|hernia|fractur|metast|polip|divertic|consolidac|atelect|enfisema|esteatosis|megalia|hidronefros|hematoma|hemorrag|neumoperit|neumotor|edema|atrofia|hipertrof|imagen|foco|ocupacion|tumor|neoplas|infiltrad|ascitis|liquido|nodule|mass|cyst|thicken|lymphaden|lymph node|calcif|effusion|consolidat|embol|thromb|fracture|aneurysm|dilat|stenos|atelecta|emphysema|opacit|collection|ascites|polyp|diverticul|pneumothorax|hydronephros|lesion)/;

/** Todos los núcleos de hallazgo que aparecen en un texto. */
export function nucleos(texto: string): Set<string> {
  const t = plegar(texto);
  const out = new Set<string>();
  const re = new RegExp(NUCLEOS.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) out.add(m[1]);
  return out;
}

/**
 * Si una conclusión reescrita es fiel a la original: no trae medidas ni
 * interpretación nuevas, no cambia el tipo de hallazgo ("lesión" →
 * "nódulo") y no pierde hallazgos ni medidas. Con `quitar` (el texto que el
 * radiólogo pidió eliminar), lo que esté solo ahí sí puede desaparecer.
 */
export function reescrituraFiel(original: string, nueva: string, quitar = ""): boolean {
  if (!nueva.trim()) return false;
  const mO = medidas(original), mN = medidas(nueva), mQ = medidas(quitar);
  if (mN.some((m) => !mO.includes(m))) return false;
  if (inventa(nueva, original)) return false;
  const nO = nucleos(original), nN = nucleos(nueva), nQ = nucleos(quitar);
  if ([...nN].some((n) => !nO.has(n))) return false;
  const nRestoOriginal = nucleos(original.replace(quitar, " "));
  for (const n of nO) if (!nN.has(n) && (!nQ.has(n) || nRestoOriginal.has(n))) return false;
  for (const m of mO) if (!mN.includes(m) && !mQ.includes(m)) return false;
  return true;
}

export function nucleo(texto: string): string | null {
  const m = NUCLEOS.exec(plegar(texto));
  return m ? m[1] : null;
}

/** Medidas en milímetros: "23 mm", "2,3 cm" → 23. */
export function medidas(texto: string): number[] {
  const out: number[] = [];
  const re = /(\d+(?:[.,]\d+)?)\s*(mm|cm)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) {
    const n = parseFloat(m[1].replace(",", "."));
    out.push(Math.round((m[2].toLowerCase() === "cm" ? n * 10 : n) * 10) / 10);
  }
  return out;
}

/**
 * Una frase de normalidad no es un hallazgo patológico: describe que algo
 * NO está. No debe acabar en la conclusión como si fuese un problema.
 */
export function esNormalidad(frase: string): boolean {
  const t = plegar(frase).trim();
  // También en inglés ("No pericardial effusion.", "Normal caliber."): la
  // app tiene versión en inglés y con esto se preparan sus datos.
  if (/^(no |non[- ]|not |normal |unremarkable|patent\b|well[- ](placed|united)|(unchanged|stable) appearances?|the [a-z ]+ (is|are) (normal|unremarkable|patent))/.test(t) && !/^no (longer|change)/.test(t)) return true;
  return /^(no |sin |ausencia|normal|de aspecto normal|dentro de (la )?normalidad|conservad|libre de|tamano y morfologia normal)/.test(t)
    || /\b(sin alteraciones|no se (identifica|observa|aprecia|visualiza|evidencia|objetiva)n?|no hay|no existe|de caracteristicas normales)\b/.test(t)
      && !NUCLEOS.test(t.replace(/no se (identifica|observa|aprecia|visualiza|evidencia|objetiva)n?[^.]*$/, ""));
}

const GRAVE = /mass effect|efecto (de )?masa|midline shift|desviacion de (la )?linea media|herniation|herniacion|cord compression|compression of the [a-z ]*cord|compresion medular|myelopath|mielopat|contusion|lacerat|lacerac|(?<![a-z])encas|retropuls|hydrocephal|hidrocefal|(extraluminal|free|free intraperitoneal) (gas|air)|gas extraluminal|pneumatos|neumatos|endplate destruction|destruccion de (los )?platillos|spondylodisc|espondilodisc|rim.enhancing [a-z -]*collection|haemoperiton|hemoperiton|hemotor|(severe|severa|grave) [a-z ]{0,30}(stenos|estenos|hydro|hidro|narrow|compres)|defecto de replecion|infiltr|invad|invasi|(?<![a-z])masa|adenopat|metast|obstruc|obstruct|perfor|tromb|thromb|disecc|dissect|hemorr|haemorrhag|sangr|bleeding|hematom|haematom|neumotor|pneumothorax|neumoperit|pneumoperit|neumomediast|pneumomediast|absces|isquem|ischemi|ischaemi|infart|infarct|rotur|ruptur|fractur|neoplas|tumou?r|carcinom|malign|oclus|ocluid|occlu[sd]|engrosamiento (parietal |mural )?irregular|filling defect|embol|lymphaden|extravasa|(?<![a-z])mass(?![a-z])/;
const IMPORTA_SIEMPRE = /small vessel|pequeno vaso|hydroureter|hidroureter|panaliz|honeycomb|infecci|infectio|neumoni|pneumoni|bronquiolit|bronchiolit|vidrio (deslustrado|esmerilado)|ground.?glass|reticula|bronquiectas|bronchiectas|consolidacion|consolidat|estenos|stenos|indetermin|colateral|collateral|inflamator|inflammat|aneurism|aneurysm|hidronefros|hydronephros/;
const INCIDENTAL = /benign|quist|minim|calcific|granulom|ateromat|lipoma|hemangioma|degenerativ|artros|espondil|spondyl|diverticulosis|inespecific|secuela|cyst|calcif|degenerat|atherom|trace|subcentimet|atelectasias? (laminar|lineal|subsegmentari)|band-?like|(bulky|prominent) ([a-z]+ ){0,2}adrenal/;
const RELEVANTE = /epidural|endplate compression|compression of [ctls]\d|narrowing|effacement|borramiento|distend|protrusi|derrame|effusion|engros|thicken|sobrecarga|disfuncion|hipertension pulmonar|nodul|lesion|dilatad|dilatac|aumentad|agrandad|megalia|coleccion|ascitis|atelect|litiasis|calcul(o|us|i)|hernia|edema|dilat|enlarg|collection|ascites|opacit/;

/** Expresiones que llevan una palabra grave sin serlo: lo negado, lo ya curado y los falsos parecidos. */
const NO_CUENTA = [
  // "is not encased", "without significant retropulsion": negado, no grave.
  /\b(not|without|no|sin) +(?:(?:evidence of|signs of|signos de|significant|definite|significativ[ao]|clar[ao]) +)?(encas|retropuls|herniation|herniacion|mass effect|efecto (de )?masa|midline|desviacion|hydroceph|hidrocef|lacerat|lacerac|contusion|cord compression|compresion medular|free (gas|air)|extraluminal)[a-z]*/g,
  // La enfermedad crónica de pequeño vaso y el trombo mural de un aneurisma no son lo agudo.
  /(chronic )?small vessel (ischaemic|ischemic)|isquemi[a-z]* cronic[a-z]*( de pequeno vaso)?|mural thromb[a-z]*|trombo mural/g,
  // "without thrombus", "sin signos de obstrucción". No si niega un cambio
  // ("no change in the mass") ni si no descarta ("no se descarta malignidad").
  /\b(without|no|sin) +(?:(?:signs?|evidence|signos?|evidencia|datos) (?:of|de) )?(?:(?!change|cambio|increase|decrease|aumento|se |con |with |longer|puede|permite)[a-z]+ )?(infiltr|invas|obstru|perfor|trombo|thromb|disecc|dissect|hemorrag|haemorrhag|sangr|absces|isquem|isch|infart|infarct|rotur|ruptur|fractur|metast|oclus|occlus|extravas)[a-z]*/g,
  /\b(healed|old|chronic|remote|lacunar|antigu[ao]s?|cronic[ao]s?|consolidad[ao]s?) (?:[a-z]+ ){0,3}(fractur|infart|infarct)[a-z]*/g,
  /\b(fractur|infart|infarct)[a-z]* (?:[a-z]+ ){0,4}(healed|chronic|lacunar(es)?|antigu[ao]s?|cronic[ao]s?|consolidad[ao]s?)\b/g,
  /non-? ?obstruct[a-z]*|no obstructiv[oa]s?|hemorroid[a-z]*|haemorrhoid[a-z]*|embolizaci?[a-z]*|(bone|muscle|body|fat) mass|masa (osea|muscular|corporal)|obstructive (pulmonary|lung|airways?)|pulmonar obstructiva/g,
];

/**
 * Qué importa. Tres niveles por palabras clave, transparentes y
 * revisables — no pretende ser criterio clínico, solo lo que haría
 * cualquier radiólogo al cerrar un informe:
 *   0 · lo grave o lo que cambia el manejo (infiltra, adenopatía, fractura…)
 *   1 · lo relevante (nódulos, derrames, dilataciones, lo que mide ≥ 10 mm)
 *   2 · lo incidental (quistes, "probablemente benigno", "mínimo"), que
 *       queda en los hallazgos pero no va a la conclusión.
 */
export function gravedad(frase: string): 0 | 1 | 2 {
  const completa = plegar(frase);
  const t = NO_CUENTA.reduce((x, re) => x.replace(re, " "), completa);
  if (/small vessel|pequeno vaso|\b(old|chronic|antiguo|cronico) [a-z ]*(infarct|infarto)|infarto[a-z ]* (antiguo|cronico)/.test(completa) && !GRAVE.test(t)) return 1;
  if (GRAVE.test(t)) {
    // Una adenopatía estable o que no llega al centímetro no es lo urgente.
    const sinGanglios = t.replace(/adenopat\w*|lymphaden\w*/g, " ");
    const ganglioLeve = !GRAVE.test(sinGanglios) && /\b(stable|unchanged|estables?|sin cambios|subcentimet\w*|reactiv\w*)\b/.test(t);
    return ganglioLeve ? 1 : 0;
  }
  // "Mínima consolidación" o "panalización con quistes" sí interesan, aunque
  // lleven una palabra de las incidentales. El derrame mínimo, no.
  if (IMPORTA_SIEMPRE.test(t)) return 1;
  if (INCIDENTAL.test(t) || (/hernia(?!t)/.test(t) && !/dis[ck]|nucle|extru|strang|estrang|incarc/.test(t))) return 2;
  if (RELEVANTE.test(t)) return 1;
  if (medidas(frase).some((n) => n >= 10)) return 1;
  return 2;
}

export interface Hallazgo {
  texto: string;
  idx: number;
  normal: boolean;
  organos: string[];
  nucleo: string | null;
  medidas: number[];
  gravedad: 0 | 1 | 2;
}

const leerHallazgo = (texto: string, idx: number): Hallazgo => ({
  texto,
  idx,
  normal: esNormalidad(texto),
  organos: organos(texto).map((o) => o.id),
  nucleo: nucleo(texto),
  medidas: medidas(texto),
  gravedad: gravedad(texto),
});

export function hallazgos(dictado: string): Hallazgo[] {
  return partirFrases(dictado).map(leerHallazgo);
}

/* ── Hallazgos para la conclusión ────────────────────────────────────────
 * Una frase suelta puede perder el sitio: "Additional smaller lesions
 * measure up to 20 mm" detrás de las metástasis hepáticas habla del hígado,
 * pero en una lista numerada nadie lo sabe, y los modelos las ponían en el
 * pulmón. Ninguna comprobación posterior puede verlo: hay que evitarlo antes.
 */
const ANAFORA = /^(there (is|are) )?(also )?(an? )?((small|focal|mild|marked|several|multiple|further) )*(additional|further|other|smaller|associated|surrounding|superimposed|one of (these|them)|these|this|it|they|the (largest|smallest|maximum|minimum|lesions?|mass|tumou?r|nodules?|collection|aneurysm|thrombus|dominant)|(focus|foci|area|areas) of|otr[oa]s?|adicional(es)?|asociad[oa]s?|se asocian?|l[ao]s? (mayor(es)?|lesion(es)?|masas?|coleccion|restantes)|el (mayor|nodulo|tumor|aneurisma)|est[aeo]s?|un[oa] de ell[oa]s|presentan?|miden?)\b/;
const SITIO = /pulmon|lung|(?<![a-z])lob(e|ar|ul|es)|pleur|bronch|bronq|trache|traque|hepat|liver|higado|bil(e|iar)|gallbladder|vesicul|pancrea|splen|spleen|esplen|bazo|(?<![a-z])renal|kidney|rinon|ureter|adrenal|bladder|vejiga|prostat|uter|ovar|adnex|anex|bowel|colon|colic|c(a)?ec|ile(um|al|on)|duoden|gastr|stomach|estomag|esofag|esophag|appendi|apendic|rect(um|al|o)|periton|oment|mesent|retroperit|aort|arter|vein|vena|venos|portal|iliac|cardi|heart|corazon|coronar|ventric|atri|auricul|pericard|mediast|hilar|hilio|carinal|tracheal|axil|lymph|node|adenopat|gangli|vertebr|(?<![a-z])[ctls]\d|sacr|spin|canal|cord|disc|costal|(?<![a-z])ribs?|bone|osse|hueso|frontal|pariet|tempor|occipit|cerebr|cerebel|brain|gangl|corpus|cistern|sinus|seno|thyroid|tiroid|breast|mama|muscle|muscul|psoas|pelvi|abdom|thora|torac|neck|cuello|skull|calvar/;
const NIVEL = /(?<![a-z0-9])[ctls]\d{1,2}(?!\d)/;
const LADO = /(?<![a-z])(right|left|bilateral|both|derech[oa]s?|izquierd[oa]s?|ambos|ambas)(?![a-z])/;
const NORMAL_CLARA = /^[^;]*(?<![a-z])(is|are|remains?) (patent|intact|normal) and (is|are) not [a-z]+\.?$|^there (is|are) no |^[^;]*(?<![a-z])(is|are|remains?) (grossly )?(unremarkable|patent|intact|normal|maintained)\.?$/;

/** Los hallazgos patológicos, cada uno con lo necesario para entenderse solo. */
export function hallazgosConclusion(dictado: string): Hallazgo[] {
  const out: Hallazgo[] = [];
  let lado = "", sigue = false;
  for (const h of hallazgos(dictado)) {
    // "Left lower limb:" es un título, no un hallazgo; pero dice el lado.
    const titulo = /^([^.:;]{2,60}):$/.exec(h.texto.replace(/\*+/g, "").trim());
    if (titulo) { lado = LADO.test(plegar(titulo[1])) ? titulo[1].trim() : ""; sigue = false; continue; }
    const t = plegar(h.texto).trim();
    if (h.normal || NORMAL_CLARA.test(t)) { sigue = false; continue; }
    const minuscula = h.texto.charAt(0).toLowerCase() + h.texto.slice(1);
    // "Mild loss of vertebral body height" sin decir cuál: la de la frase anterior.
    const sinNivel = /vertebral body height|altura (del cuerpo )?vertebral/.test(t) && !NIVEL.test(t) && out.length > 0 && NIVEL.test(plegar(out[out.length - 1].texto));
    if (sigue && ((ANAFORA.test(t) && !SITIO.test(t)) || sinNivel)) {
      const previo = out[out.length - 1];
      out[out.length - 1] = leerHallazgo(`${previo.texto.replace(/[.;\s]+$/, "")}; ${minuscula}`, previo.idx);
      continue;
    }
    out.push(lado && !LADO.test(t) ? leerHallazgo(`${lado}: ${minuscula}`, h.idx) : h);
    sigue = true;
  }
  return out;
}

/* ── Plantilla ───────────────────────────────────────────────────────── */

export interface Seccion { clave: string; etiqueta: string }

/** Las secciones de la plantilla, en su orden: "**Liver**: {liver}". */
export function secciones(plantilla: string, lang: OutputLanguage): Seccion[] {
  const out: Seccion[] = [];
  const cuerpo = plantilla.split(/\*{4}CONCLUSION\*{4}/i)[0];
  const re = /\*\*([^*\n]+?)\*\*\s*:/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cuerpo))) {
    const clave = m[1].trim();
    if (/^(FINDINGS|HALLAZGOS)$/i.test(clave)) continue;
    out.push({ clave, etiqueta: translateSectionLabel(clave, lang) || clave });
  }
  return out;
}

/**
 * La sección de un hallazgo.
 *
 * Primero por anatomía (el órgano que se menciona ANTES en la frase: en
 * "engrosamiento colónico que infiltra el omento" manda el colon). Si no,
 * por palabras compartidas con el nombre de la sección, que es lo que
 * permite que funcione en plantillas que esta tabla no conoce — "rotura
 * del menisco medial" encuentra la sección "Menisco medial" sin que nadie
 * haya escrito "menisco" en ningún sitio.
 */
export function seccionDe(h: Hallazgo, secs: Seccion[]): Seccion | null {
  for (const id of h.organos) {
    const org = ORGANOS.find((o) => o.id === id)!;
    // Primero por el nombre en inglés de la plantilla, que es inequívoco;
    // solo si no, por la etiqueta traducida (plantillas propias en español).
    const s = secs.find((x) => org.sec.test(plegar(x.clave))) || secs.find((x) => org.es.test(plegar(x.etiqueta)));
    if (s) return s;
  }
  // Un órgano sin sección propia en esta plantilla va a las "porciones
  // incluidas" de su región: un quiste hepático en un TC de tórax es
  // "Porciones incluidas del abdomen", no "Otros hallazgos".
  for (const id of h.organos) {
    const r = ORGANOS.find((o) => o.id === id)!.region;
    const re = r === "abd" ? /abdom/ : r === "tor" ? /thora|chest/ : r === "cab" ? /head|brain|cran/ : null;
    const s = re && secs.find((x) => re.test(plegar(x.clave)) && /includ|portion/.test(plegar(x.clave)));
    if (s) return s;
  }
  // Palabras genéricas que no dicen de qué estructura se habla: "pared
  // abdominal" no es "aorta abdominal".
  const GENERICAS = /^(abdomi|pelvic|pelvis|izquie|derech|inferi|superi|anteri|poster|latera|bilate|region|estruc|struct|inclui|includ|portio|porcio|tejido|tissue|partes|lesion|cambio|imagen|aspect|normal|signif|other|otros)$/;
  const palabras = (s: string) => new Set(plegar(s).split(/[^a-z]+/).filter((w) => w.length >= 5).map((w) => w.slice(0, 6)).filter((w) => !GENERICAS.test(w)));
  const de = palabras(h.texto);
  let mejor: Seccion | null = null;
  let puntos = 0;
  for (const s of secs) {
    const p = [...palabras(`${s.etiqueta} ${s.clave}`)].filter((w) => de.has(w)).length;
    if (p > puntos) { puntos = p; mejor = s; }
  }
  return mejor;
}

/** Los órganos de los que trata una sección, por su nombre en la plantilla. */
export function organosDeSeccion(s: Seccion): string[] {
  const c = plegar(s.clave);
  return ORGANOS.filter((o) => o.sec.test(c)).map((o) => o.id);
}

const OTROS: Record<string, string> = { es: "Otros hallazgos", en: "Other findings", pt: "Outros achados" };
const SIN_ALTERACIONES: Record<string, string> = {
  es: "Sin alteraciones significativas.",
  en: "No significant abnormalities.",
  pt: "Sem alterações significativas.",
};
const RESTO: Record<string, (lista: string) => string> = {
  es: (l) => `El resto de las estructuras evaluadas (${l}) no muestran alteraciones significativas.`,
  en: (l) => `The remaining evaluated structures (${l}) show no significant abnormalities.`,
  pt: (l) => `As demais estruturas avaliadas (${l}) não apresentam alterações significativas.`,
};

export type ModoLocal = "dictation_only" | "structured" | "compact";

/**
 * Los hallazgos, montados con las palabras del radiólogo.
 *
 * Mismas reglas que el prompt de la nube, cumplidas por código:
 *  - solo dictado: solo las secciones con algo dictado;
 *  - estructurado: todas, con la frase de normalidad de cada sección
 *    donde no se ha dictado nada;
 *  - solo hallazgos: las dictadas y un único párrafo para el resto;
 *  - en todos, lo que no encaja en ninguna sección va a "Otros hallazgos",
 *    y nada se pierde.
 */
export function hallazgosLocales(p: {
  plantilla: string;
  dictado: string;
  modo: ModoLocal;
  lang: OutputLanguage;
  modalidad: string;
  /** Frases de normalidad propias del radiólogo, por clave en inglés. */
  normalidad?: Map<string, string>;
  /** Quién decide la sección de cada frase; por defecto, la anatomía. */
  colocar?: (h: Hallazgo, secs: Seccion[]) => Seccion | null;
}): string {
  const secs = secciones(p.plantilla, p.lang);
  const hs = hallazgos(p.dictado);
  const porSeccion = new Map<string, string[]>();
  const huerfanos: string[] = [];

  for (const h of hs) {
    const s = secs.length ? (p.colocar || seccionDe)(h, secs) : null;
    const frase = pulir(h.texto);
    if (!frase) continue;
    if (s) porSeccion.set(s.clave, [...(porSeccion.get(s.clave) || []), frase]);
    else huerfanos.push(frase);
  }

  const normalidad = new Map<string, string>();
  if (p.modo === "structured") {
    const lng = p.lang === "en" ? "en" : "es";
    for (const d of (getDefaultsForModality(p.modalidad as never, lng) || []) as { section_label: string; phrase: string }[]) {
      normalidad.set(plegar(d.section_label), d.phrase);
    }
    for (const [k, v] of p.normalidad || []) normalidad.set(plegar(k), v);
  }

  const lineas: string[] = [];
  const normales: string[] = [];
  for (const s of secs) {
    const dictadas = porSeccion.get(s.clave);
    if (dictadas) {
      lineas.push(`**${s.etiqueta}**: ${dictadas.join(" ")}`);
    } else if (p.modo === "structured") {
      const frase = normalidad.get(plegar(s.clave)) || SIN_ALTERACIONES[p.lang] || SIN_ALTERACIONES.es;
      lineas.push(`**${s.etiqueta}**: ${frase}`);
    } else if (p.modo === "compact") {
      normales.push(s.etiqueta.toLowerCase());
    }
  }
  if (huerfanos.length) lineas.push(`**${OTROS[p.lang] || OTROS.es}**: ${huerfanos.join(" ")}`);
  if (p.modo === "compact" && normales.length) lineas.push((RESTO[p.lang] || RESTO.es)(normales.join(", ")));
  return lineas.join("\n");
}

/* ── La conclusión ───────────────────────────────────────────────────── */

/** Separa una conclusión en sus puntos, numerados o no. */
export function puntos(conclusion: string): string[] {
  return conclusion
    .split(/\n+|(?<=\.)\s+(?=\d+[.)]\s)/)
    .map((l) => l.replace(/^\s*(\d+[.)]|[-•*])\s*/, "").trim())
    .filter((l) => l.replace(/[.;,\s]/g, "").length > 2);
}

/**
 * Si un punto de la conclusión dice lo mismo que un hallazgo dictado: el
 * mismo tipo de hallazgo, en el mismo órgano y con las mismas medidas.
 */
export function fiel(punto: string, h: Hallazgo): boolean {
  const t = plegar(punto);
  if (h.nucleo && !t.includes(h.nucleo)) return false;
  for (const mm of h.medidas) if (!medidas(punto).includes(mm)) return false;
  if (h.organos.length && !organos(punto).some((o) => h.organos.includes(o.id))) return false;
  return Boolean(h.nucleo || h.organos.length || h.medidas.length);
}

/**
 * Si un punto añade interpretación que el radiólogo no dictó:
 * "sospechoso de malignidad", "compatible con", un diagnóstico, una
 * escala, una recomendación. Se permite si esas palabras están en el
 * dictado: entonces las dijo él.
 */
export function inventa(punto: string, dictado: string): boolean {
  // Sin género ni número: "sospechoso" dictado como "sospechosa" es lo
  // mismo dicho de otra forma, no una interpretación nueva.
  const raiz = (s: string) => plegar(s).replace(/[^a-z0-9 ]+/g, " ").replace(/(os|as|es|o|a|s)\b/g, "").replace(/\s+/g, " ").trim();
  const d = raiz(dictado);
  if (detectDiagnoses(punto, dictado).some((m) => !d.includes(raiz(m.value)))) return true;
  // Lo que la lista de diagnósticos no conoce: el lenguaje de la
  // interpretación ("sugestivo de", "compatible con", "probable") y los
  // diagnósticos habituales. Si está en el punto y no en lo dictado, lo
  // ha puesto el modelo.
  const p = plegar(punto);
  const dd = plegar(dictado);
  return INTERPRETACION.some((re) => re.test(p) && !re.test(dd));
}

const INTERPRETACION: RegExp[] = [
  /suspicio|suspect/, /suggest/, /consistent with|in keeping with|compatible with/, /(?<![a-z])likely/,
  /sugestiv|sugier/, /compatible/, /sospech/, /probabl/, /posibl/, /en relacion con/, /secundari[oa]/,
  /descartar/, /diferencial/, /recomend|aconsej|valorar|seguimiento|control evolutivo|correlacion/,
  /malign/, /benign/, /neoplas|neoplasi|tumor|carcinom|cancer|sarcoma|linfoma|mieloma|leucemi/,
  /metast/, /infecci|infeccios|neumonia|absceso|tuberculo|sepsis/, /inflamat|itis(?![a-z])/,
  /sarcoid/, /granulomat/, /isquemi|infarto/, /tromboembol|trombos/, /hipertension/, /insuficiencia/,
  /fibrosis/, /enfisema/, /edema/, /hemorragi|sangrad/, /disecci/, /aneurism/, /estadio|estadiaje|tnm/,
  /bi-?rads|li-?rads|pi-?rads|ti-?rads|lung-?rads|bosniak|fleischner/,
  // En inglés.
  /suspicious|suggest|consistent with|compatible|likely|probabl|possibl|in keeping|represent/,
  /follow-?up|recommend|advised|correlat|guideline/, /malignan|metasta|neoplas|carcinoma|lymphoma|cancer/,
  /infection|infectious|pneumonia|aspiration|abscess|inflammat|cholecystitis|appendicitis|diverticulitis/,
];

/**
 * Ancla la conclusión del modelo al dictado.
 *
 * Cada punto de la salida es o un punto del modelo que dice lo mismo que
 * se dictó sin añadir nada, o la frase dictada tal cual. Nunca otra cosa.
 * Y ningún hallazgo patológico dictado se queda fuera.
 */
export function anclarConclusion(conclusion: string, dictado: string): string {
  const hs = hallazgos(dictado).filter((h) => !h.normal);
  if (!hs.length) return conclusion;           // nada patológico que anclar

  const usados = new Set<number>();
  const salida: { texto: string; gravedad: number; idx: number }[] = [];

  for (const p of puntos(conclusion)) {
    const cubre = hs.filter((h) => fiel(p, h));
    if (cubre.length && !inventa(p, dictado)) {
      cubre.forEach((h) => usados.add(h.idx));
      salida.push({
        texto: pulir(p),
        gravedad: Math.min(...cubre.map((h) => h.gravedad)),
        idx: Math.min(...cubre.map((h) => h.idx)),
      });
      continue;
    }
    // Infiel o con interpretación inventada: en su lugar va lo dictado
    // sobre el mismo órgano. Si no habla de nada dictado, se descarta.
    const orgs = organos(p).map((o) => o.id);
    for (const h of hs) {
      if (usados.has(h.idx) || !h.organos.some((o) => orgs.includes(o))) continue;
      usados.add(h.idx);
      salida.push({ texto: pulir(h.texto), gravedad: h.gravedad, idx: h.idx });
    }
  }

  // Lo que el modelo omitió.
  for (const h of hs) {
    if (!usados.has(h.idx)) salida.push({ texto: pulir(h.texto), gravedad: h.gravedad, idx: h.idx });
  }

  return salida
    .sort((a, b) => a.gravedad - b.gravedad || a.idx - b.idx)
    .map((s, i) => `${i + 1}. ${s.texto}`)
    .join("\n");
}

const SIN_HALLAZGOS: Record<string, string> = {
  es: "Sin hallazgos significativos.",
  en: "No significant findings.",
  pt: "Sem achados significativos.",
};

/**
 * La conclusión de la versión descargable, sin modelo.
 *
 * El modelo tardaba y no filtraba: copiaba todos los hallazgos, quistes
 * incluidos. Aquí van solo los relevantes, lo grave primero, con las
 * palabras del radiólogo. Si todo es incidental, va todo (una conclusión
 * no puede quedarse vacía habiendo hallazgos).
 */
export function conclusionLocal(dictado: string, lang: OutputLanguage): string {
  const hs = hallazgos(dictado).filter((h) => !h.normal);
  if (!hs.length) return `1. ${SIN_HALLAZGOS[lang] || SIN_HALLAZGOS.es}`;
  // El antecedente quirúrgico ("colectomía subtotal estable") no es un
  // hallazgo grave, pero en un seguimiento es el contexto de todo lo demás:
  // va al final.
  const cirugia = (h: Hallazgo) => /ectomia|postquirurg|reseccion|anastomo|protesi|(?<![a-z])stent|derivacion|trasplant/.test(plegar(h.texto));
  const relevantes = hs.filter((h) => h.gravedad < 2 || cirugia(h));
  const orden = (h: Hallazgo) => (cirugia(h) && h.gravedad === 2 ? 3 : h.gravedad);
  return (relevantes.some((h) => h.gravedad < 2) ? relevantes : hs)
    .sort((a, b) => orden(a) - orden(b) || a.idx - b.idx)
    .reduce<Hallazgo[][]>((grupos, h) => {
      // Sin IA también se agrupa lo evidente: frases seguidas en
      // importancia que empiezan por el mismo sustantivo ("Adenopatías
      // hiliares…", "Adenopatías axilares…") van en un solo punto.
      const ult = grupos[grupos.length - 1];
      const pp = (t: string) => plegar(t.split(/\s+/)[0]);
      if (ult && pp(ult[0].texto).length >= 5 && pp(ult[0].texto) === pp(h.texto)) ult.push(h);
      else grupos.push([h]);
      return grupos;
    }, [])
    .map((g, i) => `${i + 1}. ${unirMismoSustantivo(g)}`)
    .join("\n");
}

/** "Adenopatías hiliares" + "Adenopatías axilares" → "Adenopatías hiliares y axilares." */
function unirMismoSustantivo(g: Hallazgo[]): string {
  const textos = g.map((h) => pulir(h.texto).replace(/\.$/, ""));
  if (textos.length === 1) return `${textos[0]}.`;
  const colas = textos.map((t) => t.split(/\s+/).slice(1).join(" "));
  const ultima = colas.pop()!;
  return `${textos[0].split(/\s+/)[0]} ${colas.join(", ")} ${/\b(the|with|and|of)\b/i.test(textos.join(" ")) ? "and" : "y"} ${ultima}.`;
}
