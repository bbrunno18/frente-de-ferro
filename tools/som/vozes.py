"""
Falas do jogo: narrador em português e tropas na língua de cada exército.
Vozes livres para uso comercial: Kokoro 82M (Apache 2.0: português, inglês e japonês), Piper thorsten (CC0, alemão) e
Piper dmitri (CC0, russo). Na pasta MODELOS: as duas vozes Piper (github.com/k2-fsa/sherpa-onnx, release tts-models) e kokoro-v1.0.onnx + voices-v1.0.bin
(github.com/thewh1teagle/kokoro-onnx, release model-files-v1.0). pip install soundfile kokoro-onnx misaki[ja]
  python3 tools/som/vozes.py MODELOS SAIDA [narrador|tropas] [filtro]
"""
import sys, os, json, subprocess, tempfile, unicodedata
import numpy as np, soundfile as sf, onnxruntime as ort
from kokoro_onnx import Kokoro
from misaki import ja
from phonemizer import phonemize
from phonemizer.backend.espeak.wrapper import EspeakWrapper
import espeakng_loader
EspeakWrapper.set_library(espeakng_loader.get_library_path()); EspeakWrapper.set_data_path(espeakng_loader.get_data_path())

M, OUT, WHAT = sys.argv[1], sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else 'tudo')
FIL = sys.argv[4] if len(sys.argv) > 4 else ''
os.makedirs(OUT, exist_ok=True)
class Piper:
    """roda uma voz Piper direto no onnxruntime; os fonemas vêm do mesmo espeak-ng que o Kokoro usa"""
    def __init__(self, d):
        f = [x for x in os.listdir(d) if x.endswith('.onnx')][0]
        self.c = json.load(open(f'{d}/{f}.json')); self.s = ort.InferenceSession(f'{d}/{f}')
    def create(self, text, speed):
        c = self.c; ph = unicodedata.normalize('NFD', phonemize(text, language=c['espeak']['voice'], backend='espeak', with_stress=True, preserve_punctuation=True, strip=True))
        m = c['phoneme_id_map']; ids = m['^'] + m['_']
        for x in ph: ids = ids + (m[x] + m['_'] if x in m else [])
        ids = np.array([ids + m['$']], np.int64)
        i = {'input': ids, 'input_lengths': np.array([ids.shape[1]], np.int64), 'scales': np.array([.667, 1 / speed, .8], np.float32)}
        if c.get('num_speakers', 1) > 1: i['sid'] = np.array([0], np.int64)
        return self.s.run(None, i)[0].squeeze(), c['audio']['sample_rate']

_e = {}
def engine(kind):
    if kind in _e: return _e[kind]
    if kind == 'kokoro': _e[kind] = Kokoro(f'{M}/kokoro-v1.0.onnx', f'{M}/voices-v1.0.bin')
    elif kind == 'ja': _e[kind] = ja.JAG2P()
    else: _e[kind] = Piper(f'{M}/{kind}')
    return _e[kind]

DE, RU = 'vits-piper-de_DE-thorsten-high', 'vits-piper-ru_RU-dmitri-medium'
# voz por exército e por tipo de tropa: (motor, língua, falante, velocidade, tom em semitons)
V = {
  'US': dict(inf=[('kokoro','en-us','am_fenrir',1.12,-1),('kokoro','en-us','am_michael',1.15,0)], veh=[('kokoro','en-us','am_onyx',1.08,-1)], air=[('kokoro','en-us','am_adam',1.12,0)]),
  'DE': dict(inf=[(DE,'',0,1,-1),(DE,'',0,1.02,1)], veh=[(DE,'',0,.95,-2)], air=[(DE,'',0,1,.5)]),
  'SU': dict(inf=[(RU,'',0,.95,-1),(RU,'',0,1,.8)], veh=[(RU,'',0,.92,-1.8)], air=[(RU,'',0,.95,.5)]),
  'JP': dict(inf=[('kokoro','ja','jm_kumo',1,-1),('kokoro','ja','jm_kumo',1.02,.8)], veh=[('kokoro','ja','jm_kumo',.95,-2)], air=[('kokoro','ja','jm_kumo',1,.3)]),
  'UK': dict(inf=[('kokoro','en-gb','bm_george',1.12,-1),('kokoro','en-gb','bm_lewis',1.15,.5)], veh=[('kokoro','en-gb','bm_lewis',1.05,-1.5)], air=[('kokoro','en-gb','bm_daniel',1.12,0)]),
  'IT': dict(inf=[('kokoro','it','im_nicola',1.12,-1),('kokoro','it','im_nicola',1.15,1)], veh=[('kokoro','it','im_nicola',1.05,-2.2)], air=[('kokoro','it','im_nicola',1.1,.4)]),
  'PT': dict(inf=[('kokoro','pt-br','pm_alex',1.12,-1),('kokoro','pt-br','pm_santa',1.18,1)], veh=[('kokoro','pt-br','pm_santa',1.08,-1)], air=[('kokoro','pt-br','pm_alex',1.12,0)]),
}
T = {
  'US': dict(selInf=['Yes, sir!','Ready, commander!','Squad standing by.',"What's the target?",'Rifle squad, ready!'], selVeh=['Armor in position.','Engine running.',"Gun's loaded.",'Awaiting orders.'], selAir=['Pilot standing by.','Ready for takeoff.','Clear skies, commander.'],
    moveInf=['Moving out!','On our way!','Roger that!',"Let's go, let's go!"], moveVeh=['Rolling out!','Driver, forward!','Copy that.'], moveAir=['Changing course.','Roger, on my way.'],
    atkInf=['Open fire!','Enemy in sight!','Give them hell!','Attack!'], atkVeh=['Target locked. Fire!','Load high explosive!','Gunner, fire!'], atkAir=['Diving in!','Target in my sights!']),
  'DE': dict(selInf=['Jawohl, Herr Kommandant!','Zu Befehl!','Trupp bereit!','Was ist das Ziel?','Wir hören, Kommandant!'], selVeh=['Panzer in Stellung.','Motor läuft.','Geschütz geladen.','Wir warten auf Befehle.'], selAir=['Pilot bereit.','Startklar!','Klarer Himmel, Kommandant.'],
    moveInf=['Vorwärts!','Wir sind unterwegs!','Verstanden!','Los, los, los!'], moveVeh=['Panzer, marsch!','Fahrer, vorwärts!','Verstanden.'], moveAir=['Kurs geändert.','Verstanden, bin unterwegs.'],
    atkInf=['Feuer frei!','Feind in Sicht!','Angriff!','Zum Angriff, vorwärts!'], atkVeh=['Ziel erfasst! Feuer!','Panzergranate laden!','Richtschütze, Feuer!'], atkAir=['Ich greife an!','Ziel im Visier!']),
  'SU': dict(selInf=['Так точно!','Слушаю, командир!','Отряд готов!','Какая цель?','Ждём приказа, командир!'], selVeh=['Танк на позиции.','Мотор работает.','Орудие заряжено.','Экипаж готов.'], selAir=['Лётчик на связи.','К взлёту готов!','Небо чистое, командир.'],
    moveInf=['Вперёд!','Есть, командир!','Понял, выдвигаемся!','Пошли, пошли, пошли!'], moveVeh=['Танки, вперёд!','Механик, полный ход!','Вас понял.'], moveAir=['Меняю курс.','Понял, вылетаю.'],
    atkInf=['Огонь по врагу!','Вижу противника!','В атаку!','За Родину, вперёд!'], atkVeh=['Цель вижу! Огонь!','Бронебойным, заряжай!','Наводчик, огонь!'], atkAir=['Захожу на цель!','Атакую!']),
  'JP': dict(selInf=['はい、司令官！','いつでも行けます！','部隊、準備完了！','目標はどこですか？','ご命令を！'], selVeh=['戦車、配置完了。','エンジン始動。','砲弾、装填完了。','命令を待っています。'], selAir=['パイロット、準備よし。','離陸準備完了。','空は晴れています、司令官。'],
    moveInf=['前進！','了解しました！','移動します！','急げ！急げ！'], moveVeh=['戦車、前進！','了解、移動開始。'], moveAir=['針路変更。','了解、向かいます。'],
    atkInf=['撃ち方、始め！','敵、発見！','突撃！','攻撃開始！'], atkVeh=['目標確認！撃て！','徹甲弾、装填！'], atkAir=['攻撃に入ります！','目標を捉えた！']),
  'UK': dict(selInf=['Yes, sir!','Section ready!','At your orders, sir.','Where do you want us?','Standing by, sir!'], selVeh=['Crew ready, sir.','Engine warm, gun loaded.','Awaiting your orders.','Armour in position.'], selAir=['Pilot ready, sir.','Ready to scramble!','Clear skies over the Channel.'],
    moveInf=['Right away, sir!','On the double!','Follow me, lads!','Keep moving, keep moving!'], moveVeh=['Driver, advance!','Moving up.','Very good, sir.'], moveAir=['Changing heading.','Roger, on my way.'],
    atkInf=['Open fire!','Enemy ahead!','Let them have it!','Charge!'], atkVeh=['Gunner, traverse left. Fire!','Load armour piercing!','Target in sight. Fire!'], atkAir=['Tally ho!','Diving in now!']),
  'IT': dict(selInf=['Agli ordini, comandante!','Squadra pronta!','Signorsì!',"Qual è l'obiettivo?",'Ai suoi ordini!'], selVeh=['Carro in posizione.','Motore acceso.','Cannone carico.','Aspettiamo ordini.'], selAir=['Pilota pronto.','Pronto al decollo!','Cielo sereno, comandante.'],
    moveInf=['Avanti!','Ci muoviamo!','Ricevuto!','Andiamo, andiamo!'], moveVeh=['Carri, avanti!','Autista, avanti tutta!','Ricevuto, comandante.'], moveAir=['Cambio rotta.','Ricevuto, arrivo.'],
    atkInf=['Fuoco a volontà!','Nemico in vista!',"All'attacco!",'Avanti, bersaglieri!'], atkVeh=['Bersaglio agganciato! Fuoco!','Carica perforante!','Cannoniere, fuoco!'], atkAir=['Scendo in picchiata!','Bersaglio nel mirino!']),
  'PT': dict(selInf=['Às ordens!','Pronto, comandante!','Na escuta!','Pelotão em posição!','Qual é o alvo?'], selVeh=['Blindado em posição.','Motores ligados.','Aguardando ordens.','Canhão carregado.'], selAir=['Piloto na escuta.','Pronto para decolar.','Céu limpo, comandante.'],
    moveInf=['Em movimento!','A caminho!','Avançando!','Vamos, vamos, vamos!'], moveVeh=['Blindado avançando!','Motorista, em frente!','Entendido.'], moveAir=['Mudando de rota.','Entendido, a caminho.'],
    atkInf=['Fogo à vontade!','Inimigo à vista!','Atacar!','Acabem com eles!'], atkVeh=['Alvo na mira! Fogo!','Carregar munição perfurante!','Artilheiro, fogo!'], atkAir=['Iniciando mergulho!','Alvo na mira!']),
}
N = dict(built=['Construção concluída.','Obra concluída.'], inf=['Unidade pronta.','Tropas prontas para o combate.','Reforços chegaram.'], veh=['Veículo pronto.','Blindado pronto para a batalha.'], air=['Aeronave pronta.','Esquadrão pronto para decolar.'],
  attack=['Nossa base está sob ataque!','Base sob ataque!','O inimigo atacou a base!'], contact=['Tropas sob fogo inimigo!','Contato inimigo!'], harv=['Caminhão tanque sob ataque!'], lowpower=['Energia baixa.'], rank=['Unidade promovida.'],
  wave=['Forças inimigas se aproximando.'], spready=['Apoio de fogo pronto.'], splaunch=['Ataque autorizado.'], lost=['Unidade perdida.','Perdemos homens.'], bldlost=['Construção perdida.','Perdemos uma construção.'], captured=['Construção capturada.'],
  funds=['Créditos insuficientes.'], win=['Missão cumprida.','Vitória.'], lose=['Missão fracassada.'], airfull=['Aeródromo lotado.'])

N_EN = dict(built=['Construction complete.'], inf=['Unit ready.','Reinforcements have arrived.'], veh=['Vehicle ready.','Armor ready for battle.'], air=['Aircraft ready.'], attack=['Our base is under attack!','The enemy is attacking our base!'],
  contact=['Troops under fire!','Enemy contact!'], harv=['Fuel truck under attack!'], lowpower=['Low power.'], rank=['Unit promoted.'], wave=['Enemy forces approaching.'], spready=['Fire support ready.'], splaunch=['Strike authorized.'],
  lost=['Unit lost.','We are losing men.'], bldlost=['Building lost.'], captured=['Building captured.'], funds=['Insufficient credits.'], win=['Mission accomplished.','Victory.'], lose=['Mission failed.'], airfull=['The airfield is full.'])

def say(v, text):
    kind, lang, sid, speed, _ = v
    if kind == 'kokoro':
        ph = lang == 'ja'
        y, sr = engine('kokoro').create(engine('ja')(text) if ph else text, voice=sid, speed=speed, lang='en-us' if ph else lang, is_phonemes=ph)
    else: y, sr = engine(kind).create(text, speed)
    x = np.array(y, dtype=np.float32); t = 0.006 * np.abs(x).max(); w = np.where(np.abs(x) > t)[0]
    return x[max(0, w[0] - int(sr * .05)): w[-1] + int(sr * .06)], sr

def ff(x, sr, af, dst):
    with tempfile.NamedTemporaryFile(suffix='.wav') as t:
        sf.write(t.name, x, sr)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', t.name, '-filter_complex', f'[0]aresample=44100,{af}[o]', '-map', '[o]', '-ac', '1', '-ar', '32000', '-b:a', '56k', dst], check=True)

pitch = lambda st, tempo=1.0: f'asetrate={44100 * 2 ** (st / 12):.0f},aresample=44100,atempo={tempo / 2 ** (st / 12):.4f}'
# campo aberto: voz gritada, com corpo, saturação leve e uma reflexão curta
FIELD = 'highpass=f=130,equalizer=f=2600:t=q:w=1:g=5,equalizer=f=350:t=q:w=1:g=-2,acompressor=threshold=0.09:ratio=5:attack=4:release=90:makeup=3,volume=1.500,asoftclip=type=atan,aecho=0.9:0.6:38|71:0.13|0.07'
# rádio de blindado e de avião: banda estreita, distorção de microfone de carvão
RADIO = 'highpass=f=280,lowpass=f=4200,equalizer=f=2200:t=q:w=1.2:g=5,acompressor=threshold=0.08:ratio=6:attack=3:release=80:makeup=2.500,volume=1.700,asoftclip=type=tanh,lowpass=f=5000'
END = 'loudnorm=I=-17:TP=-1.5:LRA=7'

if WHAT in ('tudo', 'tropas'):
    for nat, groups in T.items():
        for key, lines in groups.items():
            who = 'inf' if key.endswith('Inf') else 'veh' if key.endswith('Veh') else 'air'
            for i, tx in enumerate(lines):
                name = f'{key}{nat}{i + 1}'
                if FIL and FIL not in name: continue
                v = V[nat][who][i % len(V[nat][who])]; x, sr = say(v, tx)
                ff(x, sr, f'{pitch(v[4])},{FIELD if who == "inf" else RADIO},{END}', f'{OUT}/v_{name}.mp3')
if WHAT in ('tudo', 'narrador'):
    for key, lines, v in [(k, l, ('kokoro', 'pt-br', 'pm_santa', .98, 0)) for k, l in N.items()] + [(k + 'EN', l, ('kokoro', 'en-us', 'am_onyx', .95, 0)) for k, l in N_EN.items()]:
        for i, tx in enumerate(lines):
            name = f'{key}{i + 1}'
            if FIL and FIL not in name: continue
            x, sr = say(v, tx)
            # comandante: voz principal grave + camada uma oitava abaixo, saturação, sala de bunker
            af = (f'asplit=2[a][b];[a]{pitch(-3.2)},highpass=f=65,equalizer=f=140:t=q:w=1:g=5,equalizer=f=3000:t=q:w=1:g=5,equalizer=f=6500:t=q:w=1:g=4[m];'
                  f'[b]{pitch(-8.5)},lowpass=f=1100,volume=0.3[l];[m][l]amix=inputs=2:normalize=0,acompressor=threshold=0.08:ratio=5:attack=5:release=120:makeup=3,volume=1.300,asoftclip=type=atan,'
                  f'aecho=0.9:0.75:31|67|128:0.17|0.11|0.06,loudnorm=I=-15.5:TP=-1.2:LRA=6')
            ff(np.concatenate([x, np.zeros(int(sr * .25), np.float32)]), sr, af, f'{OUT}/v_{name}.mp3')
# junta tudo em pacotes (um por exército e um por idioma do locutor): menos downloads no celular
import glob, re
packs, idx = {}, {}
for f in sorted(glob.glob(f'{OUT}/v_*.mp3')):
    g = re.sub(r'\d+$', '', os.path.basename(f)[2:-4]); m = re.match(r'(sel|move|atk)(Inf|Veh|Air)(US|DE|SU|JP|UK|IT|PT)$', g)
    packs.setdefault('tropas-' + m[3].lower() if m else 'locutor-en' if g.endswith('EN') else 'locutor-pt', {}).setdefault(g, []).append(f)
for p, gs in packs.items():
    out = b''; idx[p] = {}
    for g, fs in gs.items():
        for f in fs: b = open(f, 'rb').read(); idx[p].setdefault(g, []).append([len(out), len(b)]); out += b; os.remove(f)
    open(f'{OUT}/{p}.mp3', 'wb').write(out)
json.dump(idx, open(f'{OUT}/indice.json', 'w'), separators=(',', ':')); print('ok', list(packs))
