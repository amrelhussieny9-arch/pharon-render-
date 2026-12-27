#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Pharon video renderer — runs on the free host, unattended.

One run = one pass over the bridge:
  1. ask the worker for the next video job (the worker already wrote the script
     with Gemini and stored it on the job),
  2. ask the worker for the whole narration in one request (/bridge/audio — the Gemini key
     never leaves Cloudflare),
  3. render the frames + mp4 with the «قاعدة في دقيقتين» pipeline,
  4. upload the mp4 to the worker, which sends it to Amr on WhatsApp.

No agent, no human, no local state: everything it needs comes from the two
secrets PHARON_BASE and PHARON_KEY. Standard library + the render pipeline.
"""

import base64
import json
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import mimetypes
import re
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, "work")
BASE = (os.environ.get("PHARON_BASE") or "").rstrip("/")
KEY = (os.environ.get("PHARON_KEY") or "").strip()
VOICE = os.environ.get("PHARON_VOICE", "Alnilam")
GH_API = os.environ.get("GITHUB_API", "https://api.github.com").rstrip("/")
GH_UPLOAD = os.environ.get("GITHUB_UPLOAD_API", "https://uploads.github.com").rstrip("/")
TIMEOUT = 180
MAX_UPLOAD = 16 * 1024 * 1024

AR_STYLE = "warm Egyptian Arabic, young male teacher, natural and energetic, like explaining to a friend"
DE_STYLE = "native German, clear and calm, natural pronunciation"


def log(msg):
    print("[render] %s" % msg, flush=True)


def call(method, path, payload=None, raw=None, ctype=None, want_bytes=False):
    if not BASE:
        raise SystemExit("PHARON_BASE is not set")
    url = BASE + path
    if KEY:
        url += ("&" if "?" in url else "?") + "key=" + urllib.parse.quote(KEY, safe="")
    data = None
    headers = {"User-Agent": "pharon-render-service/1"}
    if raw is not None:
        data = raw
        headers["Content-Type"] = ctype or "application/octet-stream"
    elif payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            body = resp.read()
            status = resp.status
    except urllib.error.HTTPError as err:
        body = err.read()
        status = err.code
    if want_bytes and status == 200:
        return status, body
    try:
        return status, json.loads(body.decode("utf-8", "replace"))
    except ValueError:
        return status, {"error": body.decode("utf-8", "replace")[:300]}


def register_if_needed():
    """First run only: claim the bridge key. The worker keeps it in D1."""
    status, body = call("POST", "/bridge/hello", payload={"key": KEY})
    if status == 200 and body.get("ok"):
        log("bridge key registered")
        return True
    log("could not register the key: %s %s" % (status, body))
    return False


def publish_release(job_id, path, prompt):
    """Publish the mp4 as a public release asset and return its URL."""
    repo = os.environ.get("GITHUB_REPOSITORY", "").strip()
    token = os.environ.get("GITHUB_TOKEN", "").strip()
    if not repo or not token:
        return None
    if os.environ.get("PHARON_RELEASE", "0").strip().lower() in ("0", "false", "no", "off"):
        return None
    try:
        probe = urllib.request.Request("%s/repos/%s" % (GH_API, repo),
                                       headers={"authorization": "Bearer " + token,
                                                "accept": "application/vnd.github+json",
                                                "user-agent": "pharon-render"})
        with urllib.request.urlopen(probe, timeout=30) as resp:
            meta = json.loads(resp.read())
        if meta.get("private"):
            log("repo is private: sending the video bytes to the worker instead of a release link")
            return None
    except Exception as err:  # noqa: BLE001
        log("could not check repo visibility (%s), trying a release" % err)
    tag = "job-%s" % job_id
    headers = {"authorization": "Bearer " + token, "accept": "application/vnd.github+json",
               "x-github-api-version": "2022-11-28", "user-agent": "pharon-render"}
    req = urllib.request.Request("%s/repos/%s/releases" % (GH_API, repo),
                                 data=json.dumps({"tag_name": tag, "name": "Pharon job %s" % job_id,
                                                  "body": "فيديو طلب: " + str(prompt)[:300]}).encode(),
                                 headers=dict(headers, **{"content-type": "application/json"}),
                                 method="POST")
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            rel = json.loads(resp.read())
    except urllib.error.HTTPError as err:
        detail = err.read().decode("utf-8", "replace")[:200]
        if err.code == 422:  # release already exists for this tag
            req2 = urllib.request.Request("%s/repos/%s/releases/tags/%s" % (GH_API, repo, tag),
                                          headers=headers)
            with urllib.request.urlopen(req2, timeout=60) as resp:
                rel = json.loads(resp.read())
        else:
            log("release create failed: %s %s" % (err.code, detail))
            return None

    name = "pharon-%s.mp4" % job_id
    with open(path, "rb") as fh:
        blob = fh.read()
    up = urllib.request.Request(
        "%s/repos/%s/releases/%s/assets?name=%s" % (GH_UPLOAD, repo, rel["id"], name),
        data=blob,
        headers=dict(headers, **{"content-type": "video/mp4"}),
        method="POST")
    try:
        with urllib.request.urlopen(up, timeout=300) as resp:
            asset = json.loads(resp.read())
    except urllib.error.HTTPError as err:
        log("asset upload failed: %s %s" % (err.code, err.read().decode("utf-8", "replace")[:200]))
        return None
    log("published release asset (%d bytes)" % len(blob))
    return asset.get("browser_download_url")


def multipart(job_id, path):
    boundary = "----pharon" + uuid.uuid4().hex
    parts = [("--%s\r\nContent-Disposition: form-data; name=\"id\"\r\n\r\n%s\r\n"
              % (boundary, job_id)).encode()]
    ctype = mimetypes.guess_type(path)[0] or "video/mp4"
    with open(path, "rb") as fh:
        blob = fh.read()
    parts.append(("--%s\r\nContent-Disposition: form-data; name=\"file\"; filename=\"%s\"\r\n"
                  "Content-Type: %s\r\n\r\n" % (boundary, os.path.basename(path), ctype)).encode())
    parts.append(blob)
    parts.append(("\r\n--%s--\r\n" % boundary).encode())
    return b"".join(parts), "multipart/form-data; boundary=%s" % boundary


def split_bundle(bundle_path, ids, out_dir, texts):
    """Cut one narration file into one clip per line.

    Primary: ffmpeg silencedetect, which matches the pauses the TTS leaves at
    line breaks. Fallback: proportional split by text length. Returns a list of
    (id, path) in the order of ids.
    """
    dur = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries',
                                         'format=duration', '-of', 'csv=p=0', bundle_path]).strip())
    cuts = []
    try:
        out = subprocess.run(['ffmpeg', '-v', 'info', '-i', bundle_path, '-af',
                              'silencedetect=noise=-35dB:d=0.18', '-f', 'null', '-'],
                             capture_output=True, text=True).stderr
        starts = [float(x) for x in re.findall(r'silence_start: ([0-9.]+)', out)]
        ends = [float(x) for x in re.findall(r'silence_end: ([0-9.]+)', out)]
        sil = []
        for i, st in enumerate(starts):
            en = ends[i] if i < len(ends) else min(dur, st + 1.0)
            sil.append((st, en, en - st))
        need = len(ids) - 1
        if need == 0:
            cuts = [(0.0, dur)]
        elif len(sil) >= need:
            # نختار أطول فترات السكون = فواصل الأسطر، مش أي وقفة جوه الجملة
            chosen = sorted(sorted(sil, key=lambda x: -x[2])[:need], key=lambda x: x[0])
            bounds = [0.0] + [(a + b) / 2.0 for (a, b, _) in chosen] + [dur]
            cuts = [(bounds[i], bounds[i + 1]) for i in range(len(bounds) - 1)]
        else:
            log("only %d pauses for %d lines" % (len(sil), len(ids)))
    except Exception as err:  # noqa: BLE001
        log("silence split failed: %s" % err)

    if not cuts:
        weights = [max(2, len(t)) for t in texts]
        total = float(sum(weights))
        acc = 0.0
        for w in weights:
            start = acc / total * dur
            acc += w
            cuts.append((start, acc / total * dur))

    made = []
    for (start, end), line_id in zip(cuts, ids):
        out = os.path.join(out_dir, line_id + ".wav")
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-ss', "%.3f" % start, '-to', "%.3f" % end,
                        '-i', bundle_path, '-ar', '24000', '-ac', '1', out], check=True)
        made.append((line_id, out))
    return made


def fetch_audio(job, audio_dir):
    """One request per video: cached lines come as clips, the rest as bundles."""
    jid = job["id"]
    status, data = call("POST", "/bridge/audio", payload={"id": jid, "voice": VOICE})
    if status != 200 or not data.get("ok"):
        raise RuntimeError("audio endpoint refused: %s %s" % (status, data))
    log("audio: %d request(s), %d cached line(s)" % (data.get("requests", 0), len(data.get("cached") or [])))
    texts = {l["id"]: l["text"] for l in data.get("lines") or []}
    made = []
    for item in data.get("cached") or []:
        path = os.path.join(audio_dir, item["id"] + ".wav")
        with open(path, "wb") as fh:
            fh.write(base64.b64decode(item["b64"]))
        made.append((item["id"], path))
    for i, bundle in enumerate(data.get("bundles") or []):
        raw = os.path.join(audio_dir, "_bundle%d.wav" % i)
        with open(raw, "wb") as fh:
            fh.write(base64.b64decode(bundle["b64"]))
        made.extend(split_bundle(raw, bundle["ids"], audio_dir, [texts.get(x, "") for x in bundle["ids"]]))
        os.unlink(raw)
    if len(made) != len(texts):
        raise RuntimeError("got %d clips for %d lines" % (len(made), len(texts)))
    # write the new clips back so the next video reuses them
    items = []
    for line_id, path in made:
        with open(path, "rb") as fh:
            items.append({"text": texts.get(line_id, ""), "lang": "de" if is_german(texts.get(line_id, "")) else "ar",
                          "b64": base64.b64encode(fh.read()).decode()})
    try:
        call("POST", "/bridge/tts-cache", payload={"items": items, "voice": VOICE})
    except Exception as err:  # noqa: BLE001
        log("cache write-back skipped: %s" % err)
    return made


def is_german(text):
    return bool(re.search(r"[A-Za-zÄÖÜäöüß]", text or "")) and not re.search(r"[\u0600-\u06FF]", text or "")


def run():
    if not KEY:
        raise SystemExit("PHARON_KEY is not set")

    status, body = call("GET", "/bridge/next")
    if status in (401, 403):
        if register_if_needed():
            status, body = call("GET", "/bridge/next")
    if status != 200:
        log("worker refused the claim: %s %s" % (status, body))
        return 2

    job = body.get("job")
    if not job:
        log("no job waiting")
        return 0

    jid = job["id"]
    script = json.loads(job.get("script") or "null")
    if not script or not script.get("lines"):
        log("job %s has no script yet" % jid)
        call("POST", "/bridge/progress", payload={"id": jid, "state": "scripting", "note": "مستني السكربت"})
        return 0

    lines = script["lines"]
    log("job %s: %r (%d lines)" % (jid, job.get("prompt", "")[:60], len(lines)))

    job_dir = os.path.join(WORK, str(jid))
    if os.path.isdir(job_dir):
        shutil.rmtree(job_dir)
    audio_dir = os.path.join(job_dir, "audio")
    os.makedirs(audio_dir)

    with open(os.path.join(job_dir, "lines.txt"), "w", encoding="utf-8") as fh:
        for ln in lines:
            fh.write("%s|%s|%s\n" % (ln["id"], ln.get("lang", "ar"), ln["text"]))
    cards = []
    for ln in lines:
        card = {"id": ln["id"]}
        for k in ("big", "boxed", "display", "highlight"):
            if k in ln:
                card[k] = ln[k]
        cards.append(card)
    with open(os.path.join(job_dir, "cards.json"), "w", encoding="utf-8") as fh:
        json.dump(cards, fh, ensure_ascii=False)
    template = (script.get("template") or "").strip().lower()
    if not template:
        probe = (job.get("prompt") or "").lower()
        keys = ("حواري", "حوار", "محادثة", "ديالوج", "dialogue", "conversation", "شخصيتين")
        if any(k in probe for k in keys) or any(ln.get("speaker") for ln in lines):
            template = "dialogue"
        else:
            template = "cards"
    aspect = (script.get("aspect") or "").strip().lower().replace(" ", "")
    if not aspect:
        probe = (job.get("prompt") or "").lower()
        tall = ("شورت", "short", "ريلز", "reels", "تيك توك", "tiktok", "طولي", "9:16")
        if any(k in probe for k in tall):
            aspect = "9:16"
        elif any(k in probe for k in ("مربع", "1:1", "square", "انستجرام")):
            aspect = "1:1"
        else:
            aspect = "16:9"
    pal = (script.get("palette") or "").strip().lower()
    if not pal:
        probe = (job.get("prompt") or "").lower()
        rules = [("yellow", ("طبخ", "وصفة", "أكل", "food", "recipe")),
                 ("blue", ("معلومة", "معلومات", "علوم", "أخبار", "news", "science")),
                 ("red", ("خطأ", "غلط", "تحذير", "warning", "mistake")),
                 ("white", ("امتحان", "اختبار", "سؤال", "quiz", "exam", "test")),
                 ("grad", ("قصة", "حكاية", "موقف", "story")),
                 ("gold", ("قاعدة", "شرح", "قواعد", "grammar", "lesson"))]
        pal = "gold"
        for name, keys in rules:
            if any(k in probe for k in keys):
                pal = name
                break
    with open(os.path.join(job_dir, "job.json"), "w", encoding="utf-8") as fh:
        json.dump({"id": jid, "prompt": job.get("prompt", ""), "template": template,
                   "aspect": aspect, "palette": pal}, fh, ensure_ascii=False)
    log("template: %s" % template)

    call("POST", "/bridge/progress", payload={"id": jid, "state": "audio", "note": "بيسجل الصوت"})
    fetch_audio(job, audio_dir)
    log("voice done for %d lines" % len(lines))

    call("POST", "/bridge/progress", payload={"id": jid, "state": "claimed", "note": "بيرندر"})
    render_job(str(jid))

    mp4 = os.path.join(WORK, "%s.mp4" % jid)
    size = os.path.getsize(mp4)
    if size > MAX_UPLOAD:
        raise RuntimeError("video is %.1f MB, over the 16 MB WhatsApp limit" % (size / 1048576.0))

    # الريبو خاص: التسليم دايمًا عن طريق KV في الوركر
    url = None
    if os.environ.get("PHARON_RELEASE", "0").strip().lower() in ("1", "true", "yes", "on"):
        url = publish_release(jid, mp4, job.get("prompt", ""))
    if url:
        status, out = call("POST", "/bridge/result", payload={"id": str(jid), "url": url})
    else:
        log("sending the video bytes to the worker (KV)")
        body, ctype = multipart(str(jid), mp4)
        status, out = call("POST", "/bridge/result", raw=body, ctype=ctype)
    if status != 200 or not out.get("ok"):
        raise RuntimeError("delivery failed: %s %s" % (status, out))
    log("delivered job %s (sent=%s via=%s)" % (jid, out.get("sent"), out.get("via")))
    return 0


def selfcheck():
    """--check: the runner must have raqm and the Arabic fonts before anything renders."""
    from PIL import features, ImageFont
    if not features.check("raqm"):
        print("FATAL: this Pillow has no raqm, Arabic letters will not join.")
        return 1
    font_path = os.path.join(HERE, "fonts", "IBMPlexSansArabic-Bold.ttf")
    if not os.path.exists(font_path):
        print("FATAL: fonts missing at %s" % font_path)
        return 1
    f = ImageFont.truetype(font_path, 40, layout_engine=ImageFont.Layout.RAQM)
    if f.getlength("الداتيف", direction="rtl", language="ar") <= 0:
        print("FATAL: the Arabic font measures nothing")
        return 1
    print("self-check ok: raqm + fonts")
    return 0


def main():
    if "--check" in sys.argv:
        return selfcheck()
    started = time.time()
    try:
        code = run()
    except Exception as err:  # noqa: BLE001 - the worker must hear about it
        log("ERROR %s" % err)
        code = 2
    log("finished in %.1fs" % (time.time() - started))
    return code


if __name__ == "__main__":
    sys.exit(main())


# ======================================================================
# محرك الكروت (render4) — ستة ألوان، وردمارك، وانتقالات
# ======================================================================
# -*- coding: utf-8 -*-

W,H=1080,1920

# ---------------------------------------------------------------- palettes
# Six styles (spec 4.1). "gold" is the original look and must stay byte-identical.
PALETTES = {
    'gold':   dict(bg=(12,12,14), bg_top=(17,15,13), bg_bot=(10,9,8), glow=(88,64,16), rule=(64,54,28),
                   accent=(232,185,58), text=(246,244,239), dim=(150,146,138),
                   band=(8,8,10), band_alpha=170, brand_text=(238,235,229)),
    'yellow': dict(bg=(26,21,10), bg_top=(31,25,12), bg_bot=(10,9,6), glow=(120,96,20), rule=(92,74,26),
                   accent=(245,197,24), text=(250,248,242), dim=(150,146,138),
                   band=(10,9,6), band_alpha=170, brand_text=(250,248,242)),
    'blue':   dict(bg=(10,26,48), bg_top=(14,34,60), bg_bot=(5,11,22), glow=(30,80,150), rule=(34,62,102),
                   accent=(79,163,255), text=(238,245,255), dim=(140,162,190),
                   band=(5,11,22), band_alpha=175, brand_text=(238,245,255)),
    'red':    dict(bg=(34,10,10), bg_top=(41,14,14), bg_bot=(13,5,5), glow=(130,30,26), rule=(96,32,30),
                   accent=(255,92,78), text=(252,244,242), dim=(172,142,138),
                   band=(13,5,5), band_alpha=175, brand_text=(252,244,242)),
    'white':  dict(bg=(250,249,245), bg_top=(252,251,248), bg_bot=(230,226,216), glow=(242,235,214), rule=(206,196,172),
                   accent=(196,154,34), text=(26,25,22), dim=(122,118,110),
                   band=(236,232,222), band_alpha=210, brand_text=(30,28,24)),
    'grad':   dict(bg=(64,26,104), bg_top=(76,30,118), bg_bot=(6,62,74), glow=(120,60,150), rule=(90,70,130),
                   accent=(255,209,102), text=(255,253,248), dim=(205,198,214),
                   band=(10,14,26), band_alpha=165, brand_text=(255,253,248)),
}
_ALIASES = {'gold': 'gold', 'أسود': 'gold', 'ذهبي': 'gold', 'black': 'gold',
            'yellow': 'yellow', 'أصفر': 'yellow',
            'blue': 'blue', 'أزرق': 'blue',
            'red': 'red', 'أحمر': 'red',
            'white': 'white', 'أبيض': 'white',
            'grad': 'grad', 'gradient': 'grad', 'متدرج': 'grad'}
PAL = PALETTES['gold']
GOLD = PAL['accent']; WHITE = PAL['text']; DIM = PAL['dim']


def palette_name(name):
    return _ALIASES.get((name or '').strip().lower(), 'gold')


def set_palette(name):
    """Switch the colour style. Returns the palette key actually used."""
    global PAL, GOLD, WHITE, DIM
    key = palette_name(name)
    PAL = PALETTES[key]
    GOLD = PAL['accent']; WHITE = PAL['text']; DIM = PAL['dim']
    return key


set_palette(os.environ.get('PHARON_PALETTE', 'gold'))
PLEX=os.path.join(os.path.dirname(os.path.abspath(__file__)),'fonts','IBMPlexSansArabic-Bold.ttf')
_c={}
def font(s):
    if s not in _c: _c[s]=ImageFont.truetype(PLEX,s,layout_engine=ImageFont.Layout.RAQM)
    return _c[s]

def L(txt,f,rtl):
    return f.getlength(txt,direction='rtl',language='ar') if rtl else f.getlength(txt)

def layout(tokens,f,rtl,maxw):
    lines=[];cur=[]
    for t in tokens:
        cand=cur+[t]
        if cur and L(' '.join(cand),f,rtl)>maxw:
            lines.append(cur);cur=[t]
        else: cur=cand
    if cur: lines.append(cur)
    return [(l,L(' '.join(l),f,rtl)) for l in lines]

def draw_block(d,lines,f,size,base_y,revealed,highlight=(),rtl=True):
    lh=int(size*1.62); idx=0
    for toks,cw in lines:
        edge=(W+cw)/2 if rtl else (W-cw)/2
        k=max(0,min(revealed-idx,len(toks)))
        if k:
            pref=' '.join(toks[:k])
            if rtl: d.text((edge,base_y),pref,font=f,fill=WHITE,anchor='rs',direction='rtl',language='ar')
            else: d.text((edge,base_y),pref,font=f,fill=WHITE,anchor='ls')
            # current word in gold
            if rtl:
                x=edge-L(pref,f,rtl)
                d.text((x,base_y),toks[k-1],font=f,fill=GOLD,anchor='ls',direction='rtl',language='ar')
            else:
                pre=' '.join(toks[:k-1])
                x=edge+(L(pre,f,rtl)+(L(' ',f,rtl) if k>1 else 0))
                d.text((x,base_y),toks[k-1],font=f,fill=GOLD,anchor='ls')
            # persistent highlights
            for hi in highlight:
                j=hi-idx
                if 0<=j<k:
                    if rtl:
                        pos=edge-L(' '.join(toks[:j+1]),f,rtl)
                        d.text((pos,base_y),toks[j],font=f,fill=GOLD,anchor='ls',direction='rtl',language='ar')
                    else:
                        pre=' '.join(toks[:j])
                        pos=edge+(L(pre,f,rtl)+(L(' ',f,rtl) if j>0 else 0))
                        d.text((pos,base_y),toks[j],font=f,fill=GOLD,anchor='ls')
        idx+=len(toks); base_y+=lh
    return base_y

def bg_image():
    p=PAL
    img=Image.new('RGB',(W,H),p['bg']); d=ImageDraw.Draw(img)
    top=p['bg_top']; bot=p['bg_bot']
    for y in range(H):
        t=y/H
        d.line([(0,y),(W,y)],fill=(int(top[0]+(bot[0]-top[0])*t),int(top[1]+(bot[1]-top[1])*t),int(top[2]+(bot[2]-top[2])*t)))
    glow=Image.new('L',(W,H),0); ImageDraw.Draw(glow).ellipse([W*0.05,-H*0.10,W*0.95,H*0.20],fill=40)
    glow=glow.filter(ImageFilter.GaussianBlur(130))
    img=Image.composite(Image.new('RGB',(W,H),p['glow']),img,glow.point(lambda v:int(v*0.5)))
    d=ImageDraw.Draw(img); d.line([(60,238),(W-60,238)],fill=p['rule'],width=2)
    return img

def draw_logo(img):
    d=ImageDraw.Draw(img); cx,cy,r=W//2,122,56
    d.ellipse([cx-r,cy-r,cx+r,cy+r],outline=GOLD,width=4)
    d.ellipse([cx-r+10,cy-r+10,cx+r-10,cy+r-10],outline=(112,90,38),width=2)
    d.text((cx,cy),'L3',font=font(52),fill=GOLD,anchor='mm')
    d.ellipse([cx-150,cy-4,cx-142,cy+4],fill=(212,175,55))
    d.ellipse([cx+142,cy-4,cx+150,cy+4],fill=(212,175,55))

def draw_author(img):
    """AMR ELHUSSEINY wordmark, top-left, in the palette's accent (spec: fixed like the logo)."""
    p=PAL
    d=ImageDraw.Draw(img)
    col=tuple(int(p['accent'][i]*0.72 + p['bg_top'][i]*0.28) for i in range(3))
    txt='A M R   E L H U S S E I N Y'
    size=22
    f=font(size)
    while f.getlength(txt) > W*0.36 and size > 12:
        size-=1; f=font(size)
    d.text((62,196),txt,font=f,fill=col,anchor='lm')


def draw_series(img):
    d=ImageDraw.Draw(img)
    d.text((W-58,122),'قاعدة في دقيقتين',font=font(38),fill=(233,230,224),anchor='rm',direction='rtl',language='ar')

def draw_brand(img):
    p=PAL
    band=Image.new('RGBA',(W,200),(0,0,0,0))
    ImageDraw.Draw(band).rectangle([0,0,W,200],fill=tuple(p['band'])+(p['band_alpha'],))
    band=band.filter(ImageFilter.GaussianBlur(16))
    img.paste(band,(0,H-200),band)
    d=ImageDraw.Draw(img)
    d.line([(W//2-150,H-152),(W//2+150,H-152)],fill=p['rule'],width=2)
    d.text((W//2,H-114),'Los Germ3n',font=font(50),fill=p['brand_text'],anchor='ms')
    d.text((W//2,H-54),'Deutsch mit Amr',font=font(36),fill=GOLD,anchor='ms')

def arrow(d,x1,y,x2,col):
    d.line([(x1,y),(x2-10,y)],fill=col,width=4)
    d.polygon([(x2,y),(x2-16,y-10),(x2-16,y+10)],fill=col)

def g_cases(img,k,y0):
    d=ImageDraw.Draw(img)
    items=[('Nominativ','الفاعل'),('Akkusativ','المفعول به'),('Dativ','المفعول غير المباشر')]
    y=y0
    for i,(de,ar) in enumerate(items):
        on=i<k; cur=(i==k-1)
        d.rounded_rectangle([90,y,W-90,y+142],radius=20,fill=(25,23,19) if on else (17,16,14),
                            outline=(140,110,44) if (on and cur) else ((76,64,32) if on else (40,37,29)),width=3 if (on and cur) else 2)
        if on:
            d.text((150,y+71),de,font=font(54),fill=GOLD if cur else WHITE,anchor='lm')
            d.text((W-150,y+71),ar,font=font(46),fill=GOLD if cur else (128,124,116),anchor='rm',direction='rtl',language='ar')
        y+=158
    return y

def g_table(img,k,y0):
    d=ImageDraw.Draw(img)
    d.text((W//2,y0),'Nominativ',font=font(34),fill=(150,146,138),anchor='ma')
    arrow(d,W//2-74,y0+92,W//2+74,(120,104,58))
    d.text((W//2,y0+148),'Akkusativ',font=font(34),fill=GOLD,anchor='ma')
    rows=[('der','den'),('die','die'),('das','das'),('die','die')]
    y=y0+210
    for i,(a,b) in enumerate(rows):
        on=i<k; cur=(i==k-1)
        d.rounded_rectangle([90,y,W-90,y+132],radius=20,fill=(25,23,19) if on else (17,16,14),
                            outline=(140,110,44) if (on and cur) else ((76,64,32) if on else (40,37,29)),width=3 if (on and cur) else 2)
        if on:
            d.text((300,y+66),a,font=font(62),fill=GOLD if cur else WHITE,anchor='mm')
            arrow(d,W//2-56,y+66,W//2+56,(120,104,58))
            d.text((800,y+66),b,font=font(62),fill=GOLD if a!=b else (206,202,194),anchor='mm')
        y+=148
    return y

def g_verbs(img,k,y0):
    d=ImageDraw.Draw(img); f=font(46)
    verbs=['haben','kaufen','essen','trinken','sehen','brauchen','lieben','schreiben','lesen','machen']
    x,y=80,y0
    for i,v in enumerate(verbs):
        w=int(f.getlength(v))+64
        if x+w>W-80: x=80; y+=104
        on=i<k; cur=(i==k-1)
        d.rounded_rectangle([x,y,x+w,y+88],radius=22,fill=(32,29,23) if on else (17,16,14),
                            outline=(140,110,44) if (on and cur) else ((76,64,32) if on else (40,37,29)),width=3 if (on and cur) else 2)
        if on: d.text((x+w/2,y+44),v,font=f,fill=GOLD if cur else WHITE,anchor='mm')
        x+=w+14
    return y+108

def g_preps(img,k,y0):
    d=ImageDraw.Draw(img)
    rows=[('für','den Vater'),('ohne','den Schlüssel'),('durch','den Park')]
    y=y0
    for i,(p,ex) in enumerate(rows):
        on=i<k; cur=(i==k-1)
        d.rounded_rectangle([90,y,W-90,y+144],radius=20,fill=(25,23,19) if on else (17,16,14),
                            outline=(140,110,44) if (on and cur) else ((76,64,32) if on else (40,37,29)),width=3 if (on and cur) else 2)
        if on:
            d.text((150,y+72),p,font=font(56),fill=GOLD,anchor='lm')
            d.text((W-150,y+72),ex,font=font(56),fill=GOLD if cur else WHITE,anchor='rm')
        y+=160
    return y

def g_pron(img,k,y0):
    d=ImageDraw.Draw(img); f=font(46); f2=font(40)
    pairs=[('ich','mich'),('du','dich'),('er','ihn'),('sie','sie'),('es','es'),('wir','uns'),('ihr','euch'),('sie','sie')]
    x,y=80,y0
    for i,(a,b) in enumerate(pairs):
        w=300
        if x+w>W-80: x=80; y+=112
        on=i<k; cur=(i==k-1)
        d.rounded_rectangle([x,y,x+w,y+94],radius=20,fill=(32,29,23) if on else (17,16,14),
                            outline=(140,110,44) if (on and cur) else ((76,64,32) if on else (40,37,29)),width=3 if (on and cur) else 2)
        if on:
            d.text((x+24,y+48),a,font=f2,fill=(140,136,128),anchor='lm')
            aw=f2.getlength(a); bw=f.getlength(b)
            arrow(d,x+24+aw+16,y+48,x+w-24-bw-16,(120,104,58))
            d.text((x+w-24,y+48),b,font=f,fill=GOLD if cur else WHITE,anchor='rm')
        x+=w+16
    return y+116

GRAPHS={'table':(g_table,4),'verbs':(g_verbs,10),'preps':(g_preps,3),'pron':(g_pron,8),'cases':(g_cases,3)}

SCREENS=[
 dict(id='a01',big=True,display='den ولا der'),
 dict(id='a02',graphic='cases',reveal='graphic'),
 dict(id='d01',big=True),
 dict(id='a03'),
 dict(id='a04',boxed=True),
 dict(id='a05',boxed=True,display='وأهم حاجة تعرفها: الأكوزاتيف بيغيّر المذكر بس. der بيبقى den والباقي كله زي ما هو.'),
 dict(id='d02',graphic='table',reveal='graphic'),
 dict(id='a06'),
 dict(id='d03',graphic='verbs',reveal='graphic'),
 dict(id='a07',boxed=True,display='وكلهم بيسألوا سؤال واحد: wen'),
 dict(id='d04',big=True),
 dict(id='a08'),
 dict(id='a09'),
 dict(id='d05',graphic='preps',reveal='graphic'),
 dict(id='a10'),
 dict(id='d06',big=True),
 dict(id='a11',display='والضمائر بتتغير كمان: ich بتبقى mich و du بتبقى dich و er بتبقى ihn'),
 dict(id='d07',graphic='pron',reveal='graphic'),
 dict(id='a12',boxed=True),
 dict(id='d08',big=True),
 dict(id='a13',display='Ich kaufe ___ Auto.',highlight=(2,)),
 dict(id='d09',display='Ich kaufe das Auto.',highlight=(2,)),
 dict(id='a14',display='Er liest ___ Brief.',highlight=(2,)),
 dict(id='d10',display='Er liest den Brief.',highlight=(2,)),
 dict(id='a15',big=True),
 dict(id='a16',display='Ich trinke ___ Kaffee.',highlight=(2,)),
 dict(id='a17',display='Wir brauchen ___ Tasche.',highlight=(2,)),
 dict(id='d11',display='den Kaffee,  die Tasche',highlight=(0,1,3,4)),
 dict(id='a18',big=True),
]
TOP=270; BOT=1700


def blend_slide(a_path, b_path, p, out, shift=44):
    """One transition frame: the incoming card slides in from the right while fading in."""
    a = Image.open(a_path).convert('RGB')
    b = Image.open(b_path).convert('RGB')
    off = int((1.0 - p) * shift)
    canvas = Image.new('RGB', (W, H), (0, 0, 0))
    canvas.paste(b, (off, 0))
    Image.blend(a, canvas, p).save(out)


def build(audiodir,outdir,pad_in=0.05):
    outdir=os.path.abspath(outdir); audiodir=os.path.abspath(audiodir)
    os.makedirs(outdir,exist_ok=True)
    spoken={}
    for l in open(LINES_FILE,encoding='utf-8'):
        if l.strip():
            sid,lang,text=l.rstrip('\n').split('|',2); spoken[sid]=(lang,text)
    dur={s['id']:float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',os.path.join(audiodir,s['id']+'.wav')]).strip()) for s in SCREENS}
    base=bg_image(); draw_logo(base); draw_series(base); draw_author(base); draw_brand(base)
    screen_states=[]
    for si,s in enumerate(SCREENS):
        cur_states=[]
        sid=s['id']; lang,text=spoken[sid]
        disp=s.get('display',text)
        if re.search(r'[\u0600-\u06FF]',disp) and re.match(r'^[A-Za-zÄÖÜäöüß]+\.$',disp.split()[-1]):
            disp=disp[:-1]
        tokens=disp.split()
        rtl=bool(re.search(r'[\u0600-\u06FF]',disp))
        g=s.get('graphic'); reveal_g=(s.get('reveal')=='graphic')
        d_total=dur[sid]; gap_after=0.10 if si<len(SCREENS)-1 else 0.9
        big=s.get('big'); size=(104 if big else 64) if rtl else (92 if big else 62)
        f=font(size)
        if reveal_g:
            gfn,gcount=GRAPHS[g]; n=gcount; weights=[3]*n
            probe=Image.new('RGB',(W,H)); h=gfn(probe,gcount,0)
            y0=int((TOP+BOT-h)/2)+20
        else:
            lines=layout(tokens,f,rtl,W-160)
            lh=int(size*1.62); nl=len(lines)
            asc,desc=f.getmetrics()
            blockh=(nl-1)*lh+asc+desc
            y0=int((TOP+BOT-blockh)/2)+asc
            n=len(tokens); weights=[max(2,len(t))+2 for t in tokens]
        tot=sum(weights); acc=0.0; times=[]
        for w in weights:
            acc+=w; times.append(pad_in+(d_total-pad_in)*(acc/tot))
        prev=0.0
        for i in range(n):
            img=base.copy(); d=ImageDraw.Draw(img)
            if reveal_g:
                gfn(img,i+1,y0)
            else:
                if s.get('boxed'):
                    d.rounded_rectangle([56,y0-asc-46,W-56,y0+(nl-1)*lh+desc+42],radius=30,fill=(21,19,17),outline=(104,84,36),width=3)
                draw_block(d,lines,f,size,y0,i+1,highlight=s.get('highlight',()),rtl=rtl)
            fn=os.path.join(outdir,f'f{si:02d}_{i:03d}.png'); img.save(fn)
            cur_states.append((fn,max(0.03,times[i]-prev))); prev=times[i]
        cur_states.append((os.path.join(outdir,f'f{si:02d}_{n-1:03d}.png'),max(0.10,(d_total+gap_after)-prev)))
        screen_states.append(cur_states)
    states=[]; prev_last=None
    for k,ss in enumerate(screen_states):
        if k>0 and ss and prev_last is not None and states:
            fn_prev,dur_prev=states[-1]
            cut=min(0.20,max(0.0,dur_prev-0.06))
            if cut>=0.10:
                states[-1]=(fn_prev,dur_prev-cut)
                steps=4
                for t in range(steps):
                    bf=os.path.join(outdir,'tr_%02d_%d.png'%(k,t))
                    blend_slide(prev_last,ss[0][0],(t+1)/float(steps+1),bf)
                    states.append((bf,cut/steps))
        states.extend(ss)
        if ss: prev_last=ss[-1][0]
    cl=os.path.join(outdir,'list.txt')
    with open(cl,'w') as fh:
        for fn,dd in states: fh.write("file '%s'\nduration %.3f\n"%(fn,dd))
        fh.write("file '%s'\n"%states[-1][0])
    aud=os.path.join(outdir,'aud'); os.makedirs(aud,exist_ok=True)
    al=os.path.join(outdir,'alist.txt')
    for s in SCREENS:
        subprocess.run(['ffmpeg','-y','-v','error','-i',os.path.join(audiodir,s['id']+'.wav'),'-ar','24000','-ac','1',os.path.join(aud,s['id']+'.wav')],check=True)
    for gname,gap in (('g1',0.10),('g3',0.90)):
        subprocess.run(['ffmpeg','-y','-v','error','-f','lavfi','-i','anullsrc=r=24000:cl=mono','-t',str(gap),'-ar','24000','-ac','1',os.path.join(aud,gname+'.wav')],check=True)
    with open(al,'w') as fh:
        for si,s in enumerate(SCREENS):
            fh.write("file '%s'\n"%os.path.join(aud,s['id']+'.wav'))
            fh.write("file '%s'\n"%os.path.join(aud,'g3.wav' if si==len(SCREENS)-1 else 'g1.wav'))
    narration=os.path.join(outdir,'narration.wav')
    subprocess.run(['ffmpeg','-y','-v','error','-f','concat','-safe','0','-i',al,'-ar','24000','-ac','1',narration],check=True)
    vd=sum(d for _,d in states)
    nd=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',narration]).strip())
    print('states',len(states),'video',round(vd,2),'audio',round(nd,2))
    return cl,narration,vd,nd


# ======================================================================
# محرك الفيديو الحواري (dialogue) — ثلاثة مقاسات وانتقالات
# ======================================================================
# -*- coding: utf-8 -*-
"""Pharon — قالب الفيديو الحواري (dialogue template).

شخصيتين في مشهد ثابت (صورة)، فقاعة كلام بتظهر على المتكلم، ترجمة عربية تحت،
وحركة كاميرا خفيفة. المشهد صورة جاهزة؛ كل حاجة تانية بتترسم frame by frame
بـ Pillow وبتتبعت لـ ffmpeg على stdin.

المدخلات: قايمة سطور [{'id','lang','text','speaker'?,'name'?}]
و مجلد أصوات فيه <id>.wav (اختياري — لو مفيش، المدة بتتقدّر من طول النص).
"""



GOLD = (214, 168, 62)
CREAM = (252, 250, 245)
INK = (30, 28, 26)
NAME_COL = (170, 116, 28)
BUBBLE_LINE = (205, 197, 182)

FFMPEG = shutil.which("ffmpeg") or "/opt/instinct/media/bin/ffmpeg"
FFPROBE = shutil.which("ffprobe") or "/opt/instinct/media/bin/ffprobe"


# ---------------------------------------------------------------- fonts
class Fonts(object):
    def __init__(self, d):
        self.paths = {
            "latin_bold": os.path.join(d, "Poppins-Bold.ttf"),
            "latin_semi": os.path.join(d, "Poppins-SemiBold.ttf"),
            "ar_bold": os.path.join(d, "Tajawal-Bold.ttf"),
            "ar_med": os.path.join(d, "IBMPlexSansArabic-Bold.ttf"),
        }
        for k, p in self.paths.items():
            if not os.path.exists(p):
                raise RuntimeError("font missing: %s" % p)
        self._c = {}

    def get(self, kind, size):
        key = (kind, int(size))
        if key not in self._c:
            self._c[key] = ImageFont.truetype(self.paths[kind], int(size),
                                              layout_engine=ImageFont.Layout.RAQM)
        return self._c[key]


def is_rtl(text):
    return any("\u0600" <= ch <= "\u06FF" for ch in text)


def measure(text, font, rtl):
    if rtl:
        return font.getlength(text, direction="rtl", language="ar")
    return font.getlength(text)


def wrap(text, font, maxw, rtl):
    words = text.split()
    lines, cur = [], []
    for w in words:
        cand = " ".join(cur + [w])
        if cur and measure(cand, font, rtl) > maxw:
            lines.append(" ".join(cur))
            cur = [w]
        else:
            cur.append(w)
    if cur:
        lines.append(" ".join(cur))
    return lines


# ---------------------------------------------------------------- bubble
def make_bubble(name, text, fonts, maxw, text_size=30, name_size=19, pad=24, radius=18, S=2):
    """Returns an RGBA bubble image with 44px transparent margin around the box."""
    rtl = is_rtl(text)
    ft = fonts.get("ar_bold" if rtl else "latin_bold", text_size * S)
    fn = fonts.get("latin_semi", name_size * S)
    lines = wrap(text, ft, (maxw - 2 * pad) * S, rtl)
    lh = int(text_size * 1.36 * S)
    tw = max([measure(l, ft, rtl) for l in lines] or [0])
    nw = measure(name.upper(), fn, False)
    bw = int(max(tw, nw) + 2 * pad * S)
    bh = int(pad * S + name_size * S * 1.5 + 6 * S + lh * len(lines) + pad * 0.85 * S)
    m = 44 * S
    img = Image.new("RGBA", (bw + 2 * m, bh + 2 * m), (0, 0, 0, 0))

    sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle(
        [m, m + 7 * S, m + bw, m + bh + 7 * S], radius=radius * S, fill=(20, 16, 10, 105))
    img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(11 * S)))

    d = ImageDraw.Draw(img)
    d.rounded_rectangle([m, m, m + bw, m + bh], radius=radius * S,
                        fill=CREAM + (255,), outline=BUBBLE_LINE + (255,), width=int(2.4 * S))
    d.text((m + pad * S, m + pad * S * 0.85), name.upper(), font=fn, fill=NAME_COL + (255,))
    y = m + pad * S * 0.85 + name_size * S * 1.55 + 6 * S
    for ln in lines:
        if rtl:
            d.text((m + bw - pad * S, y), ln, font=ft, fill=INK + (255,), anchor="ra",
                   direction="rtl", language="ar")
        else:
            d.text((m + pad * S, y), ln, font=ft, fill=INK + (255,))
        y += lh
    out = img.resize((img.width // S, img.height // S), Image.LANCZOS)
    return out


# ---------------------------------------------------------------- overlays
def make_scrim(W, H, from_frac=0.70):
    """Bottom gradient so the Arabic subtitle always reads."""
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    gh = int(H * (1.0 - from_frac))
    for i in range(gh):
        a = int(165 * (i / float(gh)) ** 1.5)
        if a:
            d.line([(0, H - gh + i), (W, H - gh + i)], fill=(8, 7, 6, a))
    return layer


def make_brand(W, H, fonts, top=False, y_frac=0.79):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x = int(W * (0.055 if top else 0.028))
    y = int(H * (0.025 if top else y_frac))
    d.text((x, y), "Los Germ3n", font=fonts.get("latin_bold", 27), fill=(246, 243, 236, 245))
    d.text((x, y + 34), "Deutsch mit Amr", font=fonts.get("latin_semi", 21), fill=GOLD + (240,))
    return layer


def make_subtitle(text, fonts, W, H, size=44, maxw_frac=0.66, y_frac=0.945):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    if not text:
        return layer
    d = ImageDraw.Draw(layer)
    f = fonts.get("ar_bold", size)
    rtl = is_rtl(text)
    lines = wrap(text, f, int(W * maxw_frac), rtl)
    lh = int(size * 1.42)
    y = int(H * y_frac) - lh * (len(lines) - 1)
    widths = [measure(ln, f, rtl) for ln in lines]
    bw = max(widths) + int(size * 1.15)
    bh = lh * len(lines) + int(size * 0.5)
    bx = (W - bw) / 2.0
    by = y - int(size * 0.38)
    d.rounded_rectangle([bx, by, bx + bw, by + bh], radius=int(size * 0.45), fill=(10, 9, 8, 140))
    for ln in lines:
        w = measure(ln, f, rtl)
        x = (W - w) / 2.0
        d.text((x + 2, y + 2), ln, font=f, fill=(0, 0, 0, 150), direction="rtl" if rtl else None,
               language="ar" if rtl else None)
        d.text((x, y), ln, font=f, fill=(255, 253, 248, 255), direction="rtl" if rtl else None,
               language="ar" if rtl else None)
    return layer


# ---------------------------------------------------------------- layout
def layout_for(W, H):
    """Portrait (shorts) and landscape (YouTube) layouts."""
    if 0.9 < (H / float(W)) < 1.11:
        return {"portrait": False, "bubble_maxw": int(W * 0.52), "bubble_size": 40, "name_size": 23,
                "anchor": {0: ("left", 0.05), 1: ("right", 0.95)},
                "a_bottom": 0.235, "b_bottom": 0.275,
                "sub_size": 46, "sub_maxw": 0.84, "sub_y": 0.835,
                "brand_top": False, "brand_y": 0.925, "scrim_from": 0.62}
    if H > W * 1.2:
        return {"portrait": True, "bubble_maxw": int(W * 0.82), "bubble_size": 44, "name_size": 25,
                "anchor": {0: ("left", 0.055), 1: ("right", 0.945)},
                "a_bottom": 0.215, "b_bottom": 0.255,
                "sub_size": 50, "sub_maxw": 0.88, "sub_y": 0.805,
                "brand_top": True, "scrim_from": 0.62}
    return {"portrait": False, "bubble_maxw": int(W * 0.33), "bubble_size": 34, "name_size": 21,
            "anchor": {0: ("right", 0.42), 1: ("left", 0.58)},
            "a_bottom": 0.30, "b_bottom": 0.31,
            "sub_size": 44, "sub_maxw": 0.66, "sub_y": 0.945,
            "brand_top": False, "scrim_from": 0.70}


# ---------------------------------------------------------------- helpers
def ease_out(a):
    return 1 - (1 - a) ** 3


def estimate_duration(text, lang):
    return 0.55 + 0.062 * max(4, len(text))


def build_timeline(lines, audio_dir=None, gap=0.12, tail=0.7):
    """One segment per line; pairs a German line with the Arabic line under it."""
    segs = []
    t = 0.0
    for i, ln in enumerate(lines):
        text = (ln.get("text") or "").strip()
        lang = (ln.get("lang") or ("ar" if is_rtl(text) else "de")).lower()
        dur = None
        if audio_dir:
            for ext in (".wav", ".mp3"):
                p = os.path.join(audio_dir, ln["id"] + ext)
                if os.path.exists(p):
                    dur = probe_duration(p)
                    break
        if not dur:
            dur = estimate_duration(text, lang)
        segs.append({"id": ln["id"], "lang": lang, "text": text, "start": t, "dur": dur,
                     "speaker": ln.get("speaker"), "name": ln.get("name"),
                     "audio": audio_dir and os.path.join(audio_dir, ln["id"] + ".wav")})
        t += dur + gap
    if segs:
        segs[-1]["dur"] += tail
    return segs, t + tail


def assign_speakers(segs, names=("Lukas", "Sophia")):
    """German lines alternate between the two characters; Arabic lines carry no bubble."""
    turn = 0
    for s in segs:
        if s["lang"] != "de":
            continue
        who = s.get("speaker")
        if who in ("A", "B", "a", "b"):
            idx = 0 if who.upper() == "A" else 1
        elif who in names:
            idx = list(names).index(who)
        elif isinstance(who, int):
            idx = who % 2
        else:
            idx = turn % 2
        s["who"] = idx
        s["who_name"] = s.get("name") or names[idx]
        turn += 1


def attach_bubbles(segs, names=("Lukas", "Sophia")):
    """A bubble stays up for the whole turn: the German line and its Arabic line."""
    if not any(sg["lang"] == "de" for sg in segs):
        # script without German lines: every line is its own turn, speakers alternate
        for i, sg in enumerate(segs):
            sg["bubble"] = sg["id"]
            sg["who"] = i % 2
            sg["who_name"] = sg.get("name") or names[sg["who"]]
        return
    last = None
    for sg in segs:
        if sg["lang"] == "de":
            last = sg
            sg["bubble"] = sg["id"]
        elif sg["lang"] == "ar" and last is not None:
            sg["bubble"] = last["id"]
            sg["who"] = last["who"]
            sg["who_name"] = last["who_name"]
        else:
            sg["bubble"] = None


def attach_subtitles(segs):
    """The Arabic line that belongs to each turn: a following ar line, else a preceding one."""
    for i, s in enumerate(segs):
        s["sub"] = ""
        if s["lang"] == "ar":
            s["sub"] = s["text"]
            continue
        if i + 1 < len(segs) and segs[i + 1]["lang"] == "ar":
            s["sub"] = segs[i + 1]["text"]
        elif i > 0 and segs[i - 1]["lang"] == "ar" and i - 2 < 0:
            s["sub"] = segs[i - 1]["text"]


# ---------------------------------------------------------------- render
def dialogue_render(scene_path, lines, out_mp4, audio_dir=None, fonts_dir=None, W=1440, H=810,
           fps=24, names=("Lukas", "Sophia"), progress=None, workdir=None):
    fonts_dir = fonts_dir or os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts")
    fonts = Fonts(fonts_dir)
    segs, total = build_timeline(lines, audio_dir)
    assign_speakers(segs, names)
    attach_bubbles(segs, names)
    attach_subtitles(segs)
    if not segs:
        raise RuntimeError("no lines to render")

    scene = Image.open(scene_path).convert("RGB")
    L = layout_for(W, H)
    scrim = make_scrim(W, H, L["scrim_from"])
    brand = make_brand(W, H, fonts, top=L["brand_top"], y_frac=L.get("brand_y", 0.79))

    # bubble per german line, subtitle per line
    bubbles = {}
    subs = {}
    for s in segs:
        if s.get("bubble") == s["id"]:
            bubbles[s["id"]] = make_bubble(s["who_name"], s["text"], fonts, L["bubble_maxw"],
                                           text_size=L["bubble_size"], name_size=L["name_size"])
        subs[s["id"]] = make_subtitle(s["sub"], fonts, W, H, size=L["sub_size"],
                                      maxw_frac=L["sub_maxw"], y_frac=L["sub_y"])

    # ---- audio track
    workdir = workdir or os.path.dirname(out_mp4)
    audio_out = os.path.join(workdir, "dialogue_audio.wav")
    have_audio = bool(audio_dir) and any(s["audio"] and os.path.exists(s["audio"]) for s in segs)
    if have_audio:
        parts = []
        for i, s in enumerate(segs):
            parts.append(s["audio"])
            if i < len(segs) - 1:
                parts.append("gap")
        lst = os.path.join(workdir, "dialogue_alist.txt")
        gapw = os.path.join(workdir, "dialogue_gap.wav")
        subprocess.run([FFMPEG, "-y", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono",
                        "-t", "0.12", "-ar", "24000", "-ac", "1", gapw], check=True)
        with open(lst, "w") as fh:
            for p in parts:
                fh.write("file '%s'\n" % (gapw if p == "gap" else p))
        subprocess.run([FFMPEG, "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", lst,
                        "-af", "apad", "-t", "%.2f" % total, "-ar", "24000", "-ac", "1", audio_out], check=True)
    else:
        subprocess.run([FFMPEG, "-y", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono",
                        "-t", "%.2f" % total, "-ar", "24000", "-ac", "1", audio_out], check=True)

    # ---- frames straight into ffmpeg
    nframes = max(1, int(round(total * fps)))
    cmd = [FFMPEG, "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
           "-s", "%dx%d" % (W, H), "-r", str(fps), "-i", "-", "-i", audio_out,
           "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-shortest", out_mp4]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)

    sw, sh = scene.size
    base_cw = min(sw, sh * (W / float(H)))
    base_ch = base_cw * H / float(W)
    tgt = (W, H)

    def base_frame(z, cy):
        cw = base_cw / z
        ch = base_ch / z
        cx = sw / 2.0
        cyy = min(max(cy * sh, ch / 2.0), sh - ch / 2.0)
        box = (cx - cw / 2.0, cyy - ch / 2.0, cx + cw / 2.0, cyy + ch / 2.0)
        return scene.resize(tgt, Image.BILINEAR, box=box)

    cur = -1
    last_idx = None
    prev_frame = None
    TR = 0.34
    for fi in range(nframes):
        t = fi / float(fps)
        # which segment are we in
        idx = 0
        for i, sg in enumerate(segs):
            if sg["start"] <= t:
                idx = i
            if sg["start"] <= t < sg["start"] + sg["dur"]:
                idx = i
                break
        s = segs[idx]
        prog = (t - s["start"]) / max(0.001, s["dur"])

        z = 1.0 + 0.05 * (t / max(0.001, total))
        cy = 0.50 - 0.012 * (t / max(0.001, total))
        img = base_frame(z, cy)

        # subtitle (cross-fade over 0.14s at the cut)
        sub = subs[s["id"]]
        img = Image.alpha_composite(img.convert("RGBA"), scrim)
        img = Image.alpha_composite(img, sub)

        # bubble
        bub_id = s.get("bubble")
        bubble = bubbles.get(bub_id) if bub_id else None
        if bubble is not None:
            local = t - s["start"]
            alpha = 1.0
            scale = 1.0
            if local < 0.18:
                a = local / 0.18
                alpha = a
                scale = 0.88 + 0.12 * ease_out(a)
            side, frac = L["anchor"][s["who"]]
            edge = int(W * frac)
            bottom = int(H * (L["a_bottom"] if s["who"] == 0 else L["b_bottom"]))
            m = 44

            def place(bw, bh):
                x = (edge - bw + m) if side == "right" else (edge - m)
                return x, bottom - bh + m

            bx, by = place(bubble.width, bubble.height)
            if scale != 1.0:
                nw = max(2, int(bubble.width * scale))
                nh = max(2, int(bubble.height * scale))
                bimg = bubble.resize((nw, nh), Image.BILINEAR)
                bx, by = place(nw, nh)
            else:
                bimg = bubble
            if alpha < 1.0:
                mask = bimg.split()[3].point(lambda v: int(v * alpha))
                img.paste(bimg, (bx, by), mask)
            else:
                img.paste(bimg, (bx, by), bimg)
            if progress and fi % 60 == 0:
                progress("frame %d/%d" % (fi, nframes))

        img = Image.alpha_composite(img, brand)

        # transition between turns: the new card slides in from the right while the old fades
        if last_idx is not None and idx != last_idx and prev_frame is not None:
            local_t = t - s["start"]
            if 0 <= local_t < TR:
                p = local_t / TR
                off = int((1.0 - p) * 44)
                canvas = Image.new("RGB", (W, H), (0, 0, 0))
                canvas.paste(img.convert("RGB"), (off, 0))
                img = Image.blend(prev_frame, canvas, p).convert("RGBA")
        prev_frame = img.convert("RGB")
        last_idx = idx

        proc.stdin.write(img.convert("RGB").tobytes())

    proc.stdin.close()
    if proc.wait() != 0:
        raise RuntimeError("ffmpeg failed on the dialogue render")
    return {"out": out_mp4, "duration": total, "segments": len(segs), "frames": nframes}


# ---------------------------------------------------------------- cli
def dialogue_main(argv):
    if len(argv) < 3:
        print("usage: dialogue.py lines.json out.mp4 [audio_dir] [fonts_dir] [scene]")
        return 2
    lines = json.load(open(argv[1], encoding="utf-8"))
    out = argv[2]
    audio = argv[3] if len(argv) > 3 else None
    fonts = argv[4] if len(argv) > 4 else None
    scene = argv[5] if len(argv) > 5 else os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "dialogue-cafe.png")
    info = render(scene, lines, out, audio_dir=audio, fonts_dir=fonts, progress=print)
    print(json.dumps(info, ensure_ascii=False))
    return 0


# ======================================================================
# رندر الجوب (render_job) — كروت أو حواري
# ======================================================================
#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Renders one bridge job with the «قاعدة في دقيقتين» pipeline.

Inputs, all under work/<id>/:
  job.json     {"id":..,"prompt":".."}
  lines.txt    id|lang|text     (one row per narration clip, same format as the
                                Akkusativ episode: a-clips Arabic, d-clips German)
  cards.json   optional list of card dicts, same keys render4.py understands
               (big, boxed, display, highlight, graphic, reveal)
  audio/<id>.wav   one clip per id, from main's tools speak

Output: work/<id>.mp4 (1080x1920, H.264 + AAC, faststart).

The renderer itself is the real render4.py from the Akkusativ episode, copied
into a scratch dir per job so its own lines.txt is the job's lines.txt. Nothing
in render4.py is edited: if the agent ships a newer render4.py, replacing the
file is enough.
"""

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, "work")
RENDERER = os.environ.get("PHARON_RENDER4", os.path.join(HERE, "render4.py"))
FFMPEG = shutil.which("ffmpeg") or "/opt/instinct/media/bin/ffmpeg"
FFPROBE = shutil.which("ffprobe") or "/opt/instinct/media/bin/ffprobe"


def die(msg):
    print("RENDER_FAILED " + msg)
    raise RuntimeError(msg)


def read_lines(path):
    rows = []
    with open(path, encoding="utf-8") as fh:
        for raw in fh:
            if not raw.strip():
                continue
            parts = raw.rstrip("\n").split("|", 2)
            if len(parts) != 3:
                die("bad line in lines.txt: %r" % raw[:80])
            rows.append({"id": parts[0].strip(), "lang": parts[1].strip(), "text": parts[2]})
    if not rows:
        die("lines.txt is empty")
    return rows


def default_cards(rows):
    cards = []
    for r in rows:
        card = {"id": r["id"]}
        if r["lang"] == "de":
            card["big"] = True
        cards.append(card)
    return cards


def check_audio(rows, audio_dir):
    missing = []
    for r in rows:
        p = os.path.join(audio_dir, r["id"] + ".wav")
        if not os.path.exists(p):
            p2 = os.path.join(audio_dir, r["id"] + ".mp3")
            if not os.path.exists(p2):
                missing.append(r["id"])
            else:
                # render4 wants .wav; convert
                wav = os.path.join(audio_dir, r["id"] + ".wav")
                subprocess.run([FFMPEG, "-y", "-v", "error", "-i", p2, "-ar", "24000", "-ac", "1", wav], check=True)
    if missing:
        die("audio missing for clips: %s" % ", ".join(missing))


def probe_duration(path):
    out = subprocess.check_output([FFPROBE, "-v", "error", "-show_entries", "format=duration",
                                   "-of", "csv=p=0", path]).strip()
    return float(out)


def render_job(job_id):
    job_dir = os.path.join(WORK, job_id)
    lines_path = os.path.join(job_dir, "lines.txt")
    audio_dir = os.path.join(job_dir, "audio")
    cards_path = os.path.join(job_dir, "cards.json")
    out_mp4 = os.path.join(WORK, "%s.mp4" % job_id)

    if not os.path.isdir(job_dir):
        die("no work dir for job %s" % job_id)
    if not os.path.exists(lines_path):
        die("no lines.txt for job %s" % job_id)
    if not os.path.isdir(audio_dir):
        die("no audio/ for job %s" % job_id)

    job_meta = {}
    meta_path = os.path.join(job_dir, "job.json")
    if os.path.exists(meta_path):
        try:
            job_meta = json.load(open(meta_path, encoding="utf-8"))
        except ValueError:
            job_meta = {}
    if (job_meta.get("template") or "").lower() == "dialogue":
        rows = read_lines(lines_path)
        check_audio(rows, audio_dir)
        asp = (job_meta.get("aspect") or "16:9").replace(" ", "").lower()
        tall = asp in ("9:16", "9x16", "portrait")
        square = asp in ("1:1", "1x1", "square")
        fname = "dialogue-cafe-tall.png" if tall else "dialogue-cafe.png"
        scene = os.environ.get("PHARON_SCENE") or os.path.join(HERE, fname)
        if not os.path.exists(scene):
            die("dialogue scene image not found at %s - upload %s to the repo root" % (scene, fname))
        fonts_dir = os.path.join(os.path.dirname(RENDERER), "fonts")
        W, H = (1080, 1920) if tall else ((1080, 1080) if square else (1440, 810))
        info = dialogue_render(scene, rows, out_mp4, audio_dir=audio_dir, fonts_dir=fonts_dir,
                          W=W, H=H, progress=lambda m: print(m))
        print("RENDER_OK %s template=dialogue segments=%d duration=%.2fs size=%.1fMB"
              % (out_mp4, info["segments"], info["duration"], os.path.getsize(out_mp4) / 1048576.0))
        return
    rows = read_lines(lines_path)
    check_audio(rows, audio_dir)
    cards = json.load(open(cards_path, encoding="utf-8")) if os.path.exists(cards_path) else default_cards(rows)
    ids = [c["id"] for c in cards]
    if ids != [r["id"] for r in rows]:
        die("cards.json ids do not match lines.txt order")

    scratch = os.path.join(job_dir, "render")
    if os.path.isdir(scratch):
        shutil.rmtree(scratch)
    os.makedirs(scratch)
    frames = os.path.join(scratch, "frames")

    global SCREENS, LINES_FILE
    SCREENS = cards
    LINES_FILE = lines_path
    log_palette = set_palette((job_meta.get("palette") or "gold"))
    print("palette %s" % log_palette)
    cl, narration, vdur, ndur = build(audio_dir, frames)

    if abs(vdur - ndur) > 0.05:
        die("timeline mismatch: video %.2fs vs audio %.2fs" % (vdur, ndur))

    cmd = [FFMPEG, "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", cl,
           "-i", narration, "-vf", "fps=30", "-c:v", "libx264", "-preset", "medium",
           "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
           "-movflags", "+faststart", "-shortest", out_mp4]
    subprocess.run(cmd, check=True)

    info = subprocess.check_output([FFPROBE, "-v", "error", "-show_entries",
                                    "format=duration,size:stream=codec_name,width,height",
                                    "-of", "default=nw=1", out_mp4]).decode()
    dur = probe_duration(out_mp4)
    size = os.path.getsize(out_mp4)
    print("RENDER_OK %s cards=%d duration=%.2fs size=%.1fMB" % (out_mp4, len(cards), dur, size / 1048576.0))
    print(info.strip())
    shutil.rmtree(scratch, ignore_errors=True)

if __name__ == "__main__":
    sys.exit(main())
