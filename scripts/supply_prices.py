"""Relevés de fournitures sur les fiches publiques, sans identifiant ni cookie.

Entrée et sortie en JSON par les flux standards. Le lanceur conserve les
identifiants du site et la signature à part. Les variantes ambiguës, prix HT,
coupons, frais de port et prix d'appel ne valent pas une confirmation.
"""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from html import unescape
import json
import re
import sys
import time
from unicodedata import normalize
from urllib.parse import urljoin, urlsplit
from urllib.robotparser import RobotFileParser

AGENT = 'StratePriceWatch'
MAX_BYTES = 8 * 1024 * 1024
DOMAINS = frozenset("""
www.stealth-gamer.com www.keebart.com rgbkeys.com merceriecenter.com
www.ungrandmarche.fr www.grandparis-fournitures.com pgdis.com www.wesco.fr
lebroyeurdecouleurs.fr www.vbs-hobby.fr www.cultura.com www.opitec.com
www.kipperscreatif.fr www.selforparis.com papeterie-bureau.fr www.toutembal.fr
www.cartonmarket.fr www.leroymerlin.fr www.3djake.fr www.crystalshop.fr
www.perlesandco.com www.sugarmania.it loupassion.com www.stragier.com
www.facilembal.fr www.amazon.fr fr.aliexpress.com cuisinemaniac.com
""".split())
PRICE = r'(\d{1,4}[,.]\d{2})\s*€'


def allowed(url):
    u = urlsplit(url)
    return (u.scheme == 'https' and u.netloc in DOMAINS and not u.fragment
            and u.path.startswith('/') and '\\' not in url and len(url) <= 350
            and not re.search(r'[\s\x00-\x1f]', url)
            and (not u.query or (u.netloc == 'www.3djake.fr' and re.fullmatch('sai=[0-9]+', u.query))
                 or (u.netloc == 'www.toutembal.fr' and u.query == 'prix=ttc')))


def norm(s):
    return ' '.join(normalize('NFKD', str(s)).encode('ascii', 'ignore').decode().casefold().split())


def plain(s):
    return ' '.join(unescape(re.sub(r'<[^>]+>', ' ', s)).split())


def attr(tag, key):
    a = re.search(r'(?:^|\s)'+re.escape(key)+r'''\s*=\s*(["'])(.*?)\1''', tag, re.I | re.S)
    return unescape(a[2]) if a else ''


def products(value):
    if isinstance(value, list):
        for x in value:
            yield from products(x)
    elif isinstance(value, dict):
        if value.get('@type') in ('Product', 'ProductGroup'):
            yield value
        if '@graph' in value:
            yield from products(value['@graph'])


def number(n):
    v = str(n).replace(',', '.')
    if not re.fullmatch(r'\d{1,5}(?:\.\d{1,6})?', v):
        raise ValueError('Montant incertain')
    return Decimal(v)


def money(n):
    return float(n.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))


def result(t, status, value=None):
    if value is not None:
        # Relire les grands écarts avant de les intégrer aux simulations.
        old = number(t['price'])
        if not (0 < value <= 1000 and old * Decimal('0.60') <= value <= old * Decimal('1.50')):
            return result(t, 'review')
    r = dict(ref=t['ref'], status=status, method='site')
    if value is not None:
        r['price'] = money(value)
    return r


def amazon(host, row, clean, text):
    asin = urlsplit(row['url']).path.removeprefix('/dp/')
    tag = re.search(r'<input\b[^>]{0,800}\bid="ASIN"[^>]{0,800}>', clean, re.I)
    title = re.search(r'id="productTitle"[^>]*>([^<]+)<', clean)
    if host != 'www.amazon.fr' or not re.fullmatch('[A-Z0-9]{10}', asin) or not tag or attr(tag[0], 'value') != asin:
        return None
    if not title or not title[1].strip() or not row.get('seller'):
        return None
    seller = norm(row['seller'])
    words = norm(text).replace(' / ', '/')
    if seller == 'amazon':
        check = re.search(r'expediteur/vendeur amazon(?:\.fr)? (?:retours|paiement|livraison|emballage)', words)
    else:
        check = re.search(r'expedie par amazon.{0,68}?vendu par '+re.escape(seller)+r'(?= |$)', words)
    if not check:
        return None
    main = re.search(r'<div\b[^>]*\bid="corePrice_feature_div"[^>]*>', clean, re.I)
    if not main or attr(main[0], 'data-csa-c-asin') != asin:
        return None
    # Ne jamais retenir un prix barré, un prix par gramme ou une recommandation.
    region = plain(clean[main.end():main.end()+6000])
    price = re.match(PRICE, region)
    if not price:
        return None
    return number(price[1])


def explicit(host, t, text, clean):
    count = t['count']
    if host == 'www.keebart.com' and t['count']==10 and '10 switches' in text and 'Blanc Clicky' in text:
        price = re.search(r'Kailh Box Switches.{0,32}?Prix total\s*:\s*'+PRICE,text,re.I)
        if price:
            return number(price[1])
    if host == 'rgbkeys.com' and 'Kailh BOX V2 White' in text:
        price = re.search(r'(?<!\d)'+str(count)+r'\s+switches\s*€\s*(\d{1,4}[,.]\d{2})',text)
        if price:
            return number(price[1])
    if host == 'www.toutembal.fr' and 'Prix unitaire € (TTC)' in text:
        sizes=[50,150,300,500]
        table=re.search(r'215\s*x\s*155\s*x\s*50 mm\s+50\s+'+r'(\d+\.\d{2})\s+'*4, text)
        if table and count in sizes and all(str(n)+' à ' in text or str(n)+' et +' in text for n in sizes):
            return number(table[1+sizes.index(count)])*count
    if host == 'www.grandparis-fournitures.com':
        minimum = t.get('min', 1)
        p = re.search(r'\bpar '+str(minimum)+r'(?: et \+)? \d+[,.]\d{2} € HT '+PRICE+r' TTC', text)
        if p:
            return number(p[1])
    if host == 'www.stragier.com':
        tiers = re.search(r'de 0 à 24,99 m\s*:\s*'+PRICE+r'/m de 25 à 10 000 m\s*:\s*'+PRICE+'/m', text)
        if tiers and count in (100, 2500):
            return number(tiers[2 if count == 2500 else 1])*count/100
    if host == 'www.facilembal.fr':
        total = re.search(r'Vendu par paquet de '+str(count)+r' unités.{0,110}?Prix total de \d+,\d+ € HT \(soit '+PRICE+r' TTC\)', text)
        if total:
            return number(total[1])
    if host == 'www.cartonmarket.fr' and t['key'] == 'box':
        price = re.search(r'Prix TTC à l.unit[ée]\s*:\s*'+PRICE, text, re.I)
        if price and ('soit '+str(count)+' unités de ce produit') in text:
            return number(price[1])*count
    if host == 'www.crystalshop.fr':
        if count == 1:
            price = re.search(r'Pliers.{0,33}?'+PRICE+r' En stock', text, re.I)
        else:
            price = re.search(r'Achetez-en '+str(count)+r' à '+PRICE+r' l.unit', text)
        if price:
            return number(price[1])*count
    if host == 'merceriecenter.com':
        if t['key'] == 'ring' and count == 1:
            price = re.search(r'Anneau Porte Clé 3cm avec chaînette 6,4cm '+PRICE+r' / pièce.{0,45} en stock', text, re.I)
            if price:
                return number(price[1])
        if t['key'] == 'ribbon' and count == 2200:
            price = re.search(r'Ruban Satin (?:Rouge )?10mm.{0,65}?'+PRICE, text, re.I)
            if price and re.search(r'Couleur\s*:\s*Rouge',text,re.I) and re.search(r'(?:22\s*m|22 mètres)', text, re.I):
                return number(price[1])
    if host == 'cuisinemaniac.com':
        price = re.search(r'Quantité 30 boîtes.{0,110}?En stock.{0,116}?Ajouter au panier[^€]{0,8}€\s*(\d{1,4},\d{2}) EUR', text, re.I)
        if price and count == 30 and '20,3 x 15,2 x 5 cm' in text and 'Blanc' in text:
            return number(price[1])
    return None


SPECIAL = {'www.stragier.com','www.facilembal.fr','www.crystalshop.fr','merceriecenter.com',
           'www.grandparis-fournitures.com','cuisinemaniac.com','www.toutembal.fr'}
# Les domaines ci-dessous ont une fiche produit dédiée par article ou par lot.
SINGLE = {
    'www.stealth-gamer.com':r'\bswitch',
    'www.ungrandmarche.fr':r'anneau',
    'pgdis.com':r'peinture.*acrylique',
    'lebroyeurdecouleurs.fr':r'[- ](?:pipettes?|godets?|mini-pots?)|^godet',
    'www.vbs-hobby.fr':r'pinceau',
    'www.opitec.com':r'kraft.*a4',
    'www.kipperscreatif.fr':r'kraft|carton',
    'www.selforparis.com':r'frisure',
    'www.cartonmarket.fr':r'caisses?.*carton',
    'www.3djake.fr':r'colle|cutter',
    'www.perlesandco.com':r'pince',
    'www.sugarmania.it':r'boite.*fenetre',
    'loupassion.com':r'ruban.*satin',
}


def parse(t, doc):
    host = urlsplit(t['url']).netloc
    clean = re.sub(r'<(script|style|svg|noscript)\b[^>]*>.*?</\1\s*>', ' ', doc, flags=re.I | re.S)
    text = plain(clean)
    title = re.search(r'<title[^>]*>(.*?)</title', clean, re.I | re.S)
    if not title or re.search('captcha|access denied|robot check|just a moment|accès refusé', title[1], re.I):
        return result(t, 'blocked')
    if host == 'www.crystalshop.fr':
        left = re.search(r"Il n.en reste que (\d+)", text, re.I)
        if left and int(left[1]) < t['count']:
            return result(t, 'out')
    if host == 'www.amazon.fr':
        p = amazon(host, t, clean, text)
        return result(t, 'ok', p) if p else result(t, 'review')
    offers = []
    for part in re.findall(r'''<script\b[^>]*?type=["']application/ld\+json["'][^>]*>(.*?)</script>''', doc, re.S | re.I):
        try:
            records = list(products(json.loads(part)))
        except (ValueError, RecursionError):
            continue
        for record in records:
            candidates = record.get('offers', [])
            if isinstance(candidates, dict):
                candidates = [candidates]
            if isinstance(candidates, list):
                offers.extend((record.get('name', ''), o) for o in candidates if isinstance(o, dict))
    name, offer = offers[0] if len(offers) == 1 else ('', {})
    state = str(offer.get('availability', '')).split('/')[-1]
    if state in ('OutOfStock','Discontinued','SoldOut','PreOrder','BackOrder'):
        return result(t, 'out')
    p = explicit(host, t, text, clean)
    if p:
        return result(t, 'ok', p)
    if host in SPECIAL or (host == 'www.cartonmarket.fr' and t['key'] == 'box'):
        return result(t, 'review')
    if (host not in SINGLE or not re.search(SINGLE[host], norm(name))
            or str(offer.get('@type', '')).lower() != 'offer'
            or state not in ('InStock', 'LimitedAvailability')
            or offer.get('priceCurrency') != 'EUR' or offer.get('price') is None):
        return result(t, 'review')
    # Quand la quantité est donnée dans le titre, elle doit rester la même.
    if host in {'www.stealth-gamer.com','www.ungrandmarche.fr','lebroyeurdecouleurs.fr',
                'www.vbs-hobby.fr','www.opitec.com','www.cartonmarket.fr','www.kipperscreatif.fr'}:
        if not re.search(r'(?<!\d)'+str(t['count'])+r'(?!\d)', name):
            return result(t, 'review')
    if host == 'loupassion.com' and (str(t['count']//100)+' m') not in norm(name):
        return result(t, 'review')
    if host == 'www.3djake.fr' and t['key']=='glue' and 'moyenne' not in norm(name):
        return result(t, 'review')
    return result(t, 'ok', number(offer['price']))


def fetch(url):
    import requests
    # Une requête autonome, pas de réutilisation de cookies entre domaines.
    with requests.Session() as s:
        s.trust_env=False
        with s.get(url, timeout=(6,15), stream=True, allow_redirects=False, headers={
                'User-Agent':AGENT+'/1.0', 'Accept':'text/html,text/plain', 'Accept-Language':'fr-FR,fr;q=0.9'}) as r:
            if r.status_code != 200:
                return r.status_code, '', r.headers.get('Location', '')
            raw = bytearray()
            for chunk in r.iter_content(65536):
                raw.extend(chunk)
                if len(raw) > MAX_BYTES:
                    raise ValueError('Fiche trop longue')
            try:
                doc=raw.decode('utf-8-sig')
            except UnicodeDecodeError:
                doc=raw.decode('cp1252', 'replace')
            return 200,doc,''


def by_domain(host, entries):
    resultset=[]
    blocked=lambda rows:[result(t,'blocked') for t in rows]
    groups=defaultdict(list)
    for t in entries:
        groups[t['url']].append(t)
    try:
        code,text,_=fetch('https://'+host+'/robots.txt')
        rules=RobotFileParser()
        if code==200 and '<html' not in text[:256].lower():
            rules.parse(text.splitlines())
        elif code!=404:
            return blocked(entries)
        delay=max(2.6,rules.crawl_delay(AGENT) or 0)
        rate=rules.request_rate(AGENT)
        if rate and rate.requests:
            delay=max(delay,rate.seconds/rate.requests)
    except Exception:
        return blocked(entries)
    halt=False
    def permit(url):
        return (allowed(url) and urlsplit(url).netloc==host
                and (code==404 or rules.can_fetch(AGENT,url)))
    for url,rows in groups.items():
        if halt or not permit(url) or delay>60:
            resultset.extend(blocked(rows))
            continue
        try:
            time.sleep(delay)
            status,page,loc=fetch(url)
            if status in {301,308} and loc and permit(urljoin(url,loc)):
                time.sleep(delay)
                status,page,_=fetch(urljoin(url,loc))
            if status!=200:
                halt=status in (401,403,429,503)
                resultset.extend(blocked(rows))
                continue
            for t in rows:
                try:
                    observation=parse(t,page)
                except (ValueError,InvalidOperation,TypeError,KeyError,RecursionError):
                    observation=result(t,'review')
                halt=halt or observation['status']=='blocked'
                resultset.append(observation)
        except Exception:
            halt=True
            done={r['ref']for r in resultset}
            resultset.extend(blocked(t for t in rows if t['ref'] not in done))
    return resultset


def run(body):
    groups=defaultdict(list)
    out=[]
    rows=body['targets']
    if not 0<len(rows)<=300 or len({t['ref'] for t in rows})!=len(rows):
        raise ValueError('Liste invalide')
    for t in rows:
        if not re.fullmatch('[a-f0-9]{16}',t['ref']):
            raise ValueError('Référence invalide')
        if not allowed(t['url']):
            out.append(result(t,'blocked'))
        else:
            groups[urlsplit(t['url']).netloc].append(t)
    with ThreadPoolExecutor(max_workers=4) as pool:
        for report in pool.map(lambda x:by_domain(*x),groups.items()):
            out.extend(report)
    if len(out)!=len(rows):
        raise ValueError('Relevé incomplet')
    return {'date':body['date'],'items':out}


if __name__=='__main__':
    import requests  # Échec clair avant tout envoi si la dépendance est absente.
    sys.stdout.write(json.dumps(run(json.loads(sys.stdin.buffer.read().decode('utf-8-sig')))))
