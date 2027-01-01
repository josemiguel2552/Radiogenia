import { describe, expect, it } from "vitest";
import { aplicarElecciones, cambioClaro, juntarDudas, promptElegir, sospechosas, type Veredicto } from "../correccion-dictado";

/** El modelo elige `bien` con probabilidad `n` para la palabra `mal`. */
function elegir(texto: string, mal: string, bien: string, n: number): Veredicto[] {
  const sospecha = sospechosas(texto, "es").find((x) => x.mal === mal)!;
  const { opciones } = promptElegir(sospecha, texto, "es");
  const resto = (1 - n) / opciones.length;
  return [{ sospecha, opciones, p: [...opciones.map((o) => (o === bien ? n : o === mal.toLowerCase() ? 0.01 : resto)), 0.01] }];
}

describe("palabras bien escritas que no pintan nada", () => {
  it("las señala y ofrece el término que suena como ellas", () => {
    for (const [t, mal, bien] of [["Hernia de hielo pequeña.", "hielo", "hiato"], ["Rotura del mendigo interno.", "mendigo", "menisco"], ["Derrame particular leve.", "particular", "articular"]])
      expect(sospechosas(t, "es").find((x) => x.mal === mal)?.opciones).toContain(bien);
  });
  it("no señala un informe correcto", () => {
    expect(sospechosas("Derrame pleural derecho leve. Quiste simple en el riñón izquierdo de 12 mm.", "es").map((x) => x.mal)).toEqual([]);
  });
  it("la pregunta lleva el hueco en su sitio y la propia palabra entre las opciones", () => {
    const t = "Hígado normal. Hernia de hielo pequeña.";
    const q = promptElegir(sospechosas(t, "es").find((x) => x.mal === "hielo")!, t, "es", "TC");
    expect(q.user).toContain("Hernia de ____ pequeña.");
    expect(q.opciones).toContain("hielo");
  });
  it("cambia sola la que suena casi igual y pregunta la que no", () => {
    const a = aplicarElecciones("Derrame particular leve.", elegir("Derrame particular leve.", "particular", "articular", 0.95));
    expect(a.texto).toBe("Derrame articular leve.");
    const b = aplicarElecciones("Hernia de hielo pequeña.", elegir("Hernia de hielo pequeña.", "hielo", "hiato", 0.6));
    expect(b.texto).toBe("Hernia de hielo pequeña.");
    expect(b.dudas[0]).toMatchObject({ mal: "hielo" });
    expect(b.dudas[0].opciones[0]).toBe("hiato");
  });
  it("no toca un término correcto ni concuerda con una palabra dudosa", () => {
    expect(cambioClaro({ mal: "vesicular", bien: "vesical" }, [])).toBe(false);
    expect(cambioClaro({ mal: "moderado", bien: "moderada" }, [{ mal: "Derrota", opciones: [] }], "Derrota articular moderado.")).toBe(false);
  });
  it("no pregunta términos con terminación médica ni lo que ya se dejó como estaba", () => {
    const l = sospechosas("Ureterocele izquierdo. Microlitiasis leve. Signos de paniculitis.", "es").map((x) => x.mal);
    for (const w of ["Ureterocele", "Microlitiasis", "paniculitis"]) expect(l).not.toContain(w);
    expect(sospechosas("Hernia de hielo pequeña.", "es", ["hielo"])).toEqual([]);
  });
  it("las dudas de palabras que ya no están desaparecen", () => {
    expect(juntarDudas("Hernia de hiato.", [{ mal: "hielo", opciones: ["hiato"] }], [])).toEqual([]);
  });
});
