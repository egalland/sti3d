import json
import unittest
from unittest.mock import patch
import supply_prices as prices


def target(domain, key='switch', count=2, **extra):
    return dict(ref='a'*16, url='https://'+domain+'/produit', key=key,
                count=count, price=10, **extra)


def page(text, name='', price=10, currency='EUR', state='InStock'):
    d={'@type':'Product','name':name,'offers':{'@type':'Offer','price':price,
       'priceCurrency':currency,'availability':'https://schema.org/'+state}}
    return '<title>Fiche</title><script type="application/ld+json">'+json.dumps(d)+'</script>'+text


class Prices(unittest.TestCase):
    def test_domain_and_rules(self):
        for bad in ['https://localhost/','https://joe@www.amazon.fr/dp/AAA',
                    'https://www.amazon.fr.example.org/a','http://www.amazon.fr/dp/a',
                    'https://www.amazon.fr:444/abc','https://127.0.0.1/p']:
            self.assertFalse(prices.allowed(bad))
        item=target('www.amazon.fr')
        with patch.object(prices,'fetch',return_value=(200,'User-agent: *\nDisallow: /','')) as fetch:
            self.assertEqual(prices.run({'targets':[item],'date':'2027-01-03'})['items'][0]['status'],'blocked')
            self.assertEqual(fetch.call_count,1)

    def test_ambiguity_and_absence(self):
        item=target('www.stealth-gamer.com')
        self.assertEqual(prices.parse(item,page('',name='switch x 2'))['price'],10)
        for doc in (page('',name='switch x 20'),page('',name='switch x 2',price=0),
                    page('',name='switch x 2',price=40),page('',name='switch x 2',currency='USD'),
                    page('',name='switch x 2')*2,'<title>Article</title>À partir de 9,00 €'):
            self.assertEqual(prices.parse(item,doc)['status'],'review')
        r=prices.parse(item,page('',name='switch x 2',state='OutOfStock'))
        self.assertEqual(r['status'],'out')
        self.assertNotIn('price',r)

    def test_seller_and_variant(self):
        item=target('www.amazon.fr', seller='Test vendeur')
        item['url']='https://www.amazon.fr/dp/A123456789'
        doc=('<title>Fiche</title><span id="productTitle">Exemple</span><input id="ASIN" value="A123456789">'
             '<div id="corePrice_feature_div" data-csa-c-asin="A123456789">10,33€ 5,00 € / pièce</div>'
             '<p>Expédié par Amazon Vendu par Test vendeur Retours</p>')
        self.assertEqual(prices.parse(item,doc)['price'],10.33)
        for x in ('A123456789','Test vendeur','Expédié par Amazon','corePrice_feature_div'):
            self.assertNotIn('price',prices.parse(item,doc.replace(x,'Inconnu')))

    def test_lot_and_vat(self):
        item=target('www.facilembal.fr','outer',10)
        text='Vendu par paquet de 10 unités Prix total de 8,00 € HT (soit 9,60 € TTC)'
        self.assertEqual(prices.parse(item,page(text,price=.80))['price'],9.6)
        self.assertNotIn('price',prices.parse(item,page(text.replace('10 unités','100 unités'),price=.80)))
        item=target('www.grandparis-fournitures.com','sealed',1,min=8)
        text='par 2 9,00 € HT 10,80 € TTC par 8 et + 8,00 € HT 9,60 € TTC'
        self.assertEqual(prices.parse(item,page(text))['price'],9.6)
        item=target('www.crystalshop.fr','opener',3)
        text="Il n'en reste que 2 Achetez-en 3 à 3,30 € l'unité"
        self.assertEqual(prices.parse(item,page(text))['status'],'out')
        self.assertEqual(prices.parse(item,page(text.replace('que 2','que 4')))['price'],9.90)

    def test_unavailable_or_protected_page(self):
        item=target('fr.aliexpress.com')
        self.assertNotIn('price',prices.parse(item,page('Prix conseillé 10,00 €')))
        self.assertEqual(prices.parse(item,'<title>Access denied</title>')['status'],'blocked')
        with self.assertRaises(ValueError):
            prices.run({'targets':[item,item],'date':'2027-01-03'})


if __name__=='__main__':
    unittest.main()
