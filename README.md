# Your Mind

Joc de festa per a mòbil inspirat en la mecànica de The Mind: surt una pregunta, cadascú escriu la seva resposta (un número) a una pissarra d'amagat i, sense parlar, heu d'anar baixant les pissarres de més petita a més gran.

Juga-hi a: https://martifarranc.github.io/YourMind/

## Modes
- **Normal:** tothom rep la mateixa pregunta.
- **Impostor:** un jugador rep una pregunta "germana" (amb una resposta d'ordre semblant) i ni ell ho sap fins que es llegeix la pregunta real en veu alta. Al final de la ronda es vota qui era.
- **Sí o No 🥃:** surt una pregunta de sí o no a l'atzar i teniu 10 segons (configurable) per respondre al mòbil. Es formen dos grups i **el grup amb menys gent fa un xupito**. Empat: beu tothom. Tothom igual: no beu ningú. Qui no respon a temps també beu. L'app porta el compte de xupitos de cadascú.

## Regles
- **Vides ❤️:** si algú baixa la pissarra quan un altre en tenia una de més baixa, es perd una vida i les més baixes queden descartades.
- **Comodins 🛟:** si tots els que queden l'accepten, es revela qui té el número més baix i es juga sol.
- **Recompenses:** +1 comodí cada 3 rondes, +1 vida a les rondes 4, 8...
- **Comprovació automàtica** (opcional): cadascú escriu el número també al mòbil i l'app detecta els errors. Si es desactiva, l'amfitrió marca els errors a mà.
- Les preguntes picants 🌶️ es poden desactivar.

## Com funciona per dins
És una web 100% estàtica (GitHub Pages). No hi ha servidor propi:
- El mòbil de **qui crea la sala fa de servidor**. La resta s'hi connecta directament per WebRTC amb [PeerJS](https://peerjs.com/) (inclòs a `vendor/`), que fa servir el servidor públic i gratuït de PeerJS només per posar en contacte els mòbils.
- L'amfitrió ha de tenir la web oberta durant la partida (l'app demana que la pantalla no s'apagui). Si recarrega la pàgina, la sala es recupera sola i els altres es reconnecten.

## Fitxers
- `index.html`, `style.css`: la pàgina.
- `app.js`: pantalles i connexions.
- `game.js`: regles del joc (s'executa al mòbil de l'amfitrió).
- `questions.js`: totes les preguntes, cadascuna amb la seva versió d'impostor.
- `yesno.js`: les preguntes del mode Sí o No.

## Provar-ho en local
```
python3 -m http.server 8080
```
I obre http://localhost:8080.
