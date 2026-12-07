import {readFileSync} from 'node:fs';

const vocabulary = JSON.parse(readFileSync(new URL('../public/data/fremdwoerter.json', import.meta.url))).words;
const styles = [
  ['Ein Meer aus Lichtern', 'Metapher', 'Ein Ausdruck wird bildlich auf etwas anderes übertragen.'],
  ['Der Wind flüstert durch die Bäume', 'Personifikation', 'Der Wind erhält eine menschliche Fähigkeit.'],
  ['Schnell wie ein Blitz', 'Vergleich', '„Wie“ verbindet zwei Dinge über eine gemeinsame Eigenschaft.'],
  ['Milch macht müde Männer munter', 'Alliteration', 'Mehrere benachbarte Wörter beginnen mit demselben Laut.'],
  ['Ich habe dir das tausendmal gesagt', 'Hyperbel', 'Die starke Übertreibung betont die Aussage.'],
  ['Wer wünscht sich keinen freien Nachmittag?', 'Rhetorische Frage', 'Eine Antwort wird hier nicht wirklich erwartet.'],
  ['Wir wollen lernen. Wir wollen spielen. Wir wollen gewinnen.', 'Anapher', 'Derselbe Ausdruck steht am Anfang mehrerer Sätze.'],
  ['Ein beredtes Schweigen', 'Oxymoron', 'Die beiden Begriffe erscheinen auf den ersten Blick widersprüchlich.'],
  ['Ihre Worte waren ein Stich ins Herz', 'Metapher', 'Die Formulierung meint bildlich, dass ihre Worte verletzt haben.'],
  ['Die Sonne lacht', 'Personifikation', 'Die Sonne wird dargestellt, als könnte sie wie ein Mensch lachen.'],
  ['Er ist stark wie ein Löwe', 'Vergleich', 'Die Stärke wird mit der eines Löwen verglichen.'],
  ['Flinke Fische flitzen fort', 'Alliteration', 'Die Wörter beginnen mit demselben Laut.']
];

const grammar = [
  ['Ich hoffe, ___ du mitspielst.', 'dass'], ['___ Buch liegt auf dem Tisch.', 'das'],
  ['Sie sagt, ___ sie Zeit hat.', 'dass'], ['Wo ist ___ Heft?', 'das'],
  ['Wir freuen uns, ___ du da bist.', 'dass'], ['Hier ist ___ Foto von gestern.', 'das'],
  ['___ Fahrrad vor der Tür gehört mir.', 'das'], ['Gut, ___ du einen Schirm dabeihast.', 'dass'],
  ['Das ist das Lied, ___ ich gesucht habe.', 'das'], ['Er glaubt, ___ die Aufgabe leicht ist.', 'dass'],
  ['___ ist mir schon einmal passiert.', 'das'], ['Es ist schön, ___ wir zusammen spielen.', 'dass']
];

export const applications = {
  woerter: {name:'WörterFlotte', subject:'Deutsch', topics:{vocabulary:'Fremdwörter', grammar:'das oder dass?'}},
  stil: {name:'StilFlotte', subject:'Deutsch', topics:{styles:'Sprachliche Mittel'}},
  mathe: {name:'MatheFlotte', subject:'Mathematik', topics:{arithmetic:'Kopfrechnen', fractions:'Bruchrechnung'}}
};

function words(level) {
  return vocabulary.filter(row => row.difficulty <= level).map((row, index) => {
    const wrong = row.meaningChoices?.length ? row.meaningChoices : [1,3,7].map(offset => vocabulary[(index+offset)%vocabulary.length].meaning);
    return {prompt:'Was bedeutet „' + row.word + '“?',answer:row.meaning,options:[row.meaning,...new Set(wrong.filter(value => value !== row.meaning))],
      explanation:row.example.replace('______',row.word)};
  });
}

function math(level, fractions) {
  const result = [];
  for (let a = 1; a <= level+4; a++) {
    for (let b = 2; b <= level+5; b++) {
      if (fractions) {
        const d = a+b+3;
        const answer = a+b;
        result.push({prompt:a+'/'+d+' + '+b+'/'+d+' = ?',answer:answer+'/'+d,
          options:[answer+'/'+d,answer+'/'+(2*d),(answer+1)+'/'+d],
          explanation:'Bei gleichem Nenner addierst du die Zähler. Der Nenner bleibt gleich.'});
        if (level >= 2) result.push({prompt:a+'/'+d+' × 1/'+b+' = ?',answer:a+'/'+(d*b),
          options:[a+'/'+(d*b),a+'/'+(d+b),(a+1)+'/'+(d*b)],explanation:'Beim Multiplizieren rechnest du Zähler mal Zähler und Nenner mal Nenner.'});
      } else {
        const multiply = level >= 2;
        const answer = multiply ? a*b : a+b;
        result.push({prompt:a+(multiply?' × ':' + ')+b+' = ?',answer:String(answer),
          options:[answer,answer+1,answer+2].map(String),explanation:multiply ? a+' Gruppen mit je '+b+' ergeben '+answer+'.' : a+' plus '+b+' ergibt '+answer+'.'});
      }
    }
  }
  return result;
}

export function questions({topic,level}) {
  if (topic === 'vocabulary') return words(level);
  if (topic === 'grammar') return grammar.map(([prompt,answer]) => ({prompt,answer,options:['das','dass'],
    explanation:answer === 'das' ? '„Das“ ist hier ein Artikel oder Pronomen. Probiere „dieses“, „jenes“ oder „welches“.' : '„Dass“ leitet hier einen Nebensatz ein.'}));
  if (topic === 'styles') return styles.map(([example,answer,explanation]) => ({prompt:'Welches Stilmittel steckt in „'+example+'“?',
    answer,explanation,options:[answer,...['Metapher','Personifikation','Vergleich','Alliteration'].filter(value => value !== answer).slice(0,level === 1 ? 2 : 3)]}));
  return math(level,topic === 'fractions');
}
