import { Link } from 'react-router-dom';
import {
  AlertTriangle, BarChart3, BookOpen, CheckCircle2, CircleDollarSign, Coins, Info, KeyRound, Mail,
  Package, Phone, Receipt, Settings, ShieldCheck, ShoppingCart, Truck, User, Users, Wallet,
} from 'lucide-react';
import { LogoMark, PageHead } from '../lib';
import { tr } from '../i18n';

export const APP_VERSION = '1.6.5';
export const DEV_NAME = 'Daniel Kavale';
export const DEV_EMAIL = 'danielkavales@gmail.com';
export const DEV_PHONE = '+243972050606';
export const DEV_PHONE_DISPLAY = '+243 972 050 606';

/* ============================ AIDE ============================ */

const STEPS: { icon: any; title: string; text: string }[] = [
  { icon: KeyRound, title: 'Se connecter', text: 'Saisissez votre nom d’utilisateur et votre mot de passe. Changez le mot de passe par défaut après la première connexion.' },
  { icon: Settings, title: 'Configurer la pharmacie', text: 'Dans « Paramètres », renseignez le nom, l’adresse, le téléphone, la devise, le taux de change et le seuil d’alerte d’expiration.' },
  { icon: Package, title: 'Créer les produits', text: 'Dans « Produits », ajoutez vos médicaments (nom, code, prix d’achat, prix de vente, seuil minimal). Vous pouvez aussi importer un fichier CSV.' },
  { icon: Truck, title: 'Réceptionner le stock', text: 'Dans « Commandes & achats », créez une commande fournisseur puis réceptionnez-la. Chaque réception crée un lot avec une date de péremption.' },
  { icon: ShoppingCart, title: 'Vendre au comptoir', text: 'Dans « Nouvelle vente », recherchez un produit, ajoutez-le au panier, choisissez le mode de paiement puis validez. Le stock baisse et la facture est archivée.' },
  { icon: Wallet, title: 'Ouvrir la caisse', text: 'Dans « Caisse & dépenses », ouvrez votre caisse avec le fonds de départ. Clôturez-la en fin de journée avec le comptage des espèces.' },
  { icon: BarChart3, title: 'Suivre l’activité', text: 'Le tableau de bord et les « Rapports » montrent les ventes, les marges, les dettes et le stock. Exportez-les en PDF ou Excel.' },
];

const MODULES: { icon: any; title: string; points: string[] }[] = [
  {
    icon: ShoppingCart, title: 'Vente au comptoir',
    points: [
      'Les lots sont proposés automatiquement par date d’expiration la plus proche (FEFO).',
      'Une vente est refusée si le stock vendable est insuffisant ou si le lot est expiré.',
      'La remise est limitée par le plafond défini dans les paramètres, sauf permission spéciale.',
      'Modes de paiement : espèces, Mobile Money, carte, virement ou paiement mixte.',
      'Après validation : ticket 80 mm, facture PDF archivée, stock diminué et mouvement tracé.',
    ],
  },
  {
    icon: Receipt, title: 'Ventes, retours et factures',
    points: [
      'Une vente validée n’est jamais supprimée : elle peut être annulée avec un motif obligatoire.',
      'Un retour peut être partiel ou total, avec remboursement et remise en stock au choix.',
      'Les factures PDF sont conservées dans « Factures archivées ».',
    ],
  },
  {
    icon: Package, title: 'Produits et stock',
    points: [
      'Chaque produit a un code unique, un prix d’achat (CDF ou USD), un prix de vente et un seuil minimal.',
      'Le stock est suivi par lot : numéro de lot, quantité et date de péremption.',
      'Les alertes signalent les ruptures, les stocks faibles, les lots proches de l’expiration et les lots expirés.',
      'Les entrées, ajustements, pertes et inventaires physiques sont tracés dans les mouvements.',
    ],
  },
  {
    icon: Truck, title: 'Achats et fournisseurs',
    points: [
      'Une commande passe par les étapes : brouillon, commandée, partiellement reçue, réceptionnée.',
      'La réception crée les lots et met à jour le stock et les prix d’achat.',
      'Les paiements fournisseurs alimentent la caisse lorsqu’ils sont faits en espèces.',
    ],
  },
  {
    icon: Wallet, title: 'Caisse et dépenses',
    points: [
      'Ouvrez la caisse avec le fonds de départ, puis clôturez-la avec le comptage physique.',
      'L’écart entre le théorique et le compté est calculé et journalisé.',
      'Les ventes en espèces, remboursements, dépenses et paiements fournisseurs en espèces passent par la caisse ouverte.',
    ],
  },
  {
    icon: Users, title: 'Utilisateurs et rôles',
    points: [
      'Chaque utilisateur a un rôle et des permissions : administrateur, gérant, caissier, gestionnaire de stock, comptable.',
      'Un administrateur peut réinitialiser un mot de passe ou désactiver un compte.',
      'Le journal d’activité enregistre les connexions et les actions sensibles.',
    ],
  },
  {
    icon: ShieldCheck, title: 'Données et sauvegardes',
    points: [
      'Les sauvegardes automatiques sont créées selon la fréquence définie dans les paramètres.',
      'Une sauvegarde manuelle peut être créée et téléchargée depuis « Paramètres & sauvegardes ».',
      'La restauration demande de saisir RESTAURER ; une sauvegarde de sécurité est faite avant.',
      'Lors d’une mise à jour, vos données sont conservées et une copie est créée dans data/pre-upgrade-backups.',
    ],
  },
];

const FAQ: { q: string; a: string }[] = [
  { q: 'Le navigateur n’affiche pas l’application', a: 'Cliquez de nouveau sur l’icône Pharmacie Bellamie. Vérifiez l’adresse http://127.0.0.1:3001 (formation : http://127.0.0.1:3002). Consultez le journal dans logs\\serveur.log.' },
  { q: 'Message « Accès refusé »', a: 'Votre rôle n’a pas la permission pour cette page. Demandez à un administrateur de l’ajouter dans « Utilisateurs ».' },
  { q: 'Vente refusée : stock insuffisant', a: 'Le stock vendable (lots non expirés) est inférieur à la quantité demandée. Réceptionnez un achat ou ajustez le stock.' },
  { q: 'Vente refusée : produit expiré', a: 'Un produit expiré ne peut pas être vendu. Retirez le lot ou enregistrez-le comme perte dans « Stocks ».' },
  { q: 'Mon mot de passe est oublié', a: 'Demandez à un administrateur de le réinitialiser depuis « Utilisateurs & audit ».' },
  { q: 'Les montants sont en USD mais je veux du CDF', a: 'Un administrateur change la devise d’affichage dans « Paramètres ». Les montants restent enregistrés en CDF.' },
  { q: 'La caisse est bloquée', a: 'La caisse est peut-être clôturée, ou votre rôle n’a pas la permission de gérer la caisse.' },
  { q: 'Erreur au lancement', a: 'Lisez logs\\serveur.log. Vous pouvez réinstaller avec Pharmacie-Bellamie-Setup.exe : vos données sont conservées.' },
  { q: 'Comment réinitialiser la base de formation', a: 'La base de formation est séparée dans data-demo. L’administrateur peut relancer la démonstration avec la commande npm run seed.' },
];

const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: 'Ctrl + K', action: 'Ouvrir la recherche globale (produits, factures, fournisseurs, lots)' },
  { keys: 'F2', action: 'Aller à « Nouvelle vente »' },
  { keys: 'Échap', action: 'Fermer une fenêtre ou la recherche' },
];

export function HelpPage() {
  return (
    <div>
      <PageHead title={tr('Centre d’aide')} sub={tr('Guide rapide pour utiliser Pharmacie Bellamie au quotidien.')} />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 space-y-4">
          {/* Premiers pas */}
          <div className="card card-pad">
            <div className="flex items-center gap-2 mb-4">
              <BookOpen size={18} style={{ color: 'var(--brand)' }} />
              <h2 className="font-extrabold text-[15.5px] m-0">{tr('Premiers pas')}</h2>
            </div>
            <div className="space-y-3">
              {STEPS.map((s, i) => (
                <div key={s.title} className="flex gap-3">
                  <div className="w-8 h-8 rounded-xl shrink-0 flex items-center justify-center font-extrabold text-[12px]" style={{ background: 'var(--brand-soft)', color: 'var(--brand-ink)' }}>{i + 1}</div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-bold text-[13.5px]"><s.icon size={14} className="muted" /> {tr(s.title)}</div>
                    <div className="muted text-[12.5px] mt-0.5 leading-relaxed">{tr(s.text)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Fonctionnement par module */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {MODULES.map((m) => (
              <div key={m.title} className="card card-pad">
                <div className="flex items-center gap-2 mb-2.5">
                  <span className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ background: 'var(--surface-3)', color: 'var(--brand)' }}><m.icon size={16} /></span>
                  <h3 className="font-extrabold text-[14px] m-0">{tr(m.title)}</h3>
                </div>
                <ul className="m-0 pl-4 space-y-1.5 text-[12.5px] leading-relaxed" style={{ color: 'var(--text-2)' }}>
                  {m.points.map((p) => <li key={p}>{tr(p)}</li>)}
                </ul>
              </div>
            ))}
          </div>

          {/* Questions fréquentes */}
          <div className="card card-pad">
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle size={18} style={{ color: 'var(--amber)' }} />
              <h2 className="font-extrabold text-[15.5px] m-0">{tr('Pannes courantes et questions fréquentes')}</h2>
            </div>
            <div className="space-y-2">
              {FAQ.map((f) => (
                <details key={f.q} className="rounded-xl px-3.5 py-2.5 border" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
                  <summary className="cursor-pointer font-semibold text-[13px]">{tr(f.q)}</summary>
                  <div className="muted text-[12.5px] mt-2 leading-relaxed">{tr(f.a)}</div>
                </details>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          {/* Raccourcis */}
          <div className="card card-pad">
            <div className="flex items-center gap-2 mb-3">
              <Coins size={17} style={{ color: 'var(--brand)' }} />
              <h2 className="font-extrabold text-[14.5px] m-0">{tr('Raccourcis clavier')}</h2>
            </div>
            <div className="space-y-2">
              {SHORTCUTS.map((s) => (
                <div key={s.keys} className="flex items-center justify-between gap-3 text-[12.5px]">
                  <span className="muted">{tr(s.action)}</span>
                  <span className="font-bold font-mono text-[11.5px] px-2 py-1 rounded-md border whitespace-nowrap" style={{ borderColor: 'var(--border-strong)', background: 'var(--surface-2)' }}>{s.keys}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Bonnes pratiques */}
          <div className="card card-pad">
            <div className="flex items-center gap-2 mb-3">
              <CheckCircle2 size={17} style={{ color: 'var(--green)' }} />
              <h2 className="font-extrabold text-[14.5px] m-0">{tr('Bonnes pratiques')}</h2>
            </div>
            <ul className="m-0 pl-4 space-y-2 text-[12.5px] leading-relaxed" style={{ color: 'var(--text-2)' }}>
              <li>{tr('Vérifiez les alertes de péremption chaque semaine.')}</li>
              <li>{tr('Ouvrez et clôturez la caisse chaque jour.')}</li>
              <li>{tr('Téléchargez une sauvegarde manuelle avant toute opération importante.')}</li>
              <li>{tr('Donnez à chaque utilisateur son propre compte.')}</li>
              <li>{tr('Changez les mots de passe par défaut après l’installation.')}</li>
            </ul>
          </div>

          {/* Comprendre la devise */}
          <div className="card card-pad">
            <div className="flex items-center gap-2 mb-3">
              <CircleDollarSign size={17} style={{ color: 'var(--brand)' }} />
              <h2 className="font-extrabold text-[14.5px] m-0">{tr('Devise et taux de change')}</h2>
            </div>
            <p className="muted text-[12.5px] leading-relaxed m-0">
              {tr('Les montants sont enregistrés en francs congolais (CDF). Vous pouvez afficher et imprimer les montants en dollars américains (USD) : ils sont convertis avec le taux de change défini dans les paramètres.')}
            </p>
            <Link to="/settings" className="link text-[12px] inline-block mt-2.5">{tr('Ouvrir les paramètres')} →</Link>
          </div>

          {/* Aide sur l’essai et la licence */}
          <div className="card card-pad">
            <div className="flex items-center gap-2 mb-3">
              <KeyRound size={17} style={{ color: 'var(--brand)' }} />
              <h2 className="font-extrabold text-[14.5px] m-0">{tr('Essai gratuit et licence')}</h2>
            </div>
            <p className="muted text-[12.5px] leading-relaxed m-0">
              {tr('L’application offre 30 jours d’essai gratuit. Après ce délai, une clé de licence est nécessaire pour continuer. Vos données sont conservées.')}
            </p>
          </div>

          {/* Support */}
          <div className="card card-pad">
            <div className="flex items-center gap-2 mb-3">
              <Info size={17} style={{ color: 'var(--brand)' }} />
              <h2 className="font-extrabold text-[14.5px] m-0">{tr('Besoin d’aide ?')}</h2>
            </div>
            <p className="muted text-[12.5px] leading-relaxed mt-0 mb-3">{tr('Contactez le développeur pour une question ou une assistance technique.')}</p>
            <div className="space-y-2 text-[12.5px]">
              <div className="flex items-center gap-2"><User size={14} className="muted" /><span className="font-bold">{DEV_NAME}</span></div>
              <div className="flex items-center gap-2"><Phone size={14} className="muted" /><a className="link" href={`tel:${DEV_PHONE}`}>{DEV_PHONE_DISPLAY}</a></div>
              <div className="flex items-center gap-2"><Mail size={14} className="muted" /><a className="link break-all" href={`mailto:${DEV_EMAIL}`}>{DEV_EMAIL}</a></div>
            </div>
            <Link to="/about" className="link text-[12px] inline-block mt-3">{tr('À propos de l’application')} →</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================ À PROPOS ============================ */

const FEATURES: { icon: any; title: string; text: string }[] = [
  { icon: ShoppingCart, title: 'Ventes au comptoir', text: 'Panier rapide, remises contrôlées, paiements multiples, ticket 80 mm et facture PDF.' },
  { icon: Package, title: 'Stocks et péremptions', text: 'Lots FEFO, alertes de rupture, stock faible, expiration proche et produits expirés.' },
  { icon: Truck, title: 'Achats et fournisseurs', text: 'Commandes, réceptions partielles ou totales, dettes et paiements fournisseurs.' },
  { icon: Wallet, title: 'Caisse et dépenses', text: 'Ouverture, clôture avec comptage, alimentations, retraits et dépenses.' },
  { icon: BarChart3, title: 'Rapports', text: 'Ventes, marges, encaissements, stocks, dettes et trésorerie en PDF et Excel.' },
  { icon: Users, title: 'Sécurité et traçabilité', text: 'Rôles, permissions, journal d’activité et sauvegardes vérifiées.' },
];

export function AboutPage() {
  return (
    <div>
      <PageHead title={tr('À propos')} sub={tr('Informations sur l’application et son développeur.')} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          {/* Identité de l'application */}
          <div className="card card-pad">
            <div className="flex items-center gap-4">
              <LogoMark size={58} />
              <div className="min-w-0">
                <div className="text-[10.5px] font-extrabold uppercase tracking-[0.16em]" style={{ color: 'var(--brand)' }}>{tr('Application de gestion pharmaceutique')}</div>
                <h1 className="text-[22px] font-extrabold tracking-tight m-0 mt-0.5">PHARMACIE BELLAMIE</h1>
                <div className="muted text-[12.5px] mt-1">{tr('Version')} {APP_VERSION} · {tr('Web, locale ou hébergée')}</div>
              </div>
            </div>
            <p className="text-[13px] leading-relaxed mt-4 mb-0" style={{ color: 'var(--text-2)' }}>
              {tr('Pharmacie Bellamie est une application web complète de gestion d’officine : ventes au comptoir, lots et péremptions, approvisionnements, caisse, rapports financiers, factures archivées, utilisateurs et sauvegardes. Elle est pensée pour le quotidien des pharmacies en République démocratique du Congo.')}
            </p>
          </div>

          {/* Fonctionnalités */}
          <div className="card card-pad">
            <h2 className="font-extrabold text-[15px] m-0 mb-3">{tr('Fonctionnalités principales')}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {FEATURES.map((f) => (
                <div key={f.title} className="rounded-xl p-3 border" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
                  <div className="flex items-center gap-2 font-bold text-[13px]"><f.icon size={15} style={{ color: 'var(--brand)' }} /> {tr(f.title)}</div>
                  <div className="muted text-[12px] mt-1 leading-snug">{tr(f.text)}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Informations techniques */}
          <div className="card card-pad">
            <h2 className="font-extrabold text-[15px] m-0 mb-3">{tr('Informations techniques')}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-[12.5px]">
              <InfoRow label={tr('Version')} value={APP_VERSION} />
              <InfoRow label={tr('Type')} value={tr('Application web (navigateur)')} />
              <InfoRow label={tr('Base de données')} value="SQLite" />
              <InfoRow label={tr('Devise')} value={tr('Franc congolais (CDF), affichage USD possible')} />
              <InfoRow label={tr('Langues')} value={tr('Français, anglais')} />
              <InfoRow label={tr('Fuseau horaire')} value="Africa/Kinshasa" />
              <InfoRow label={tr('Modes')} value={tr('Production et Formation (démo)')} />
              <InfoRow label={tr('Droits')} value={tr('© 2026 Daniel Kavale')} />
            </div>
          </div>
        </div>

        <div className="space-y-4">
          {/* Développeur */}
          <div className="card card-pad">
            <div className="flex items-center gap-2 mb-3">
              <User size={17} style={{ color: 'var(--brand)' }} />
              <h2 className="font-extrabold text-[15px] m-0">{tr('Développeur')}</h2>
            </div>
            <div className="rounded-xl p-4 mb-3 text-center" style={{ background: 'var(--brand-soft)' }}>
              <div className="w-14 h-14 rounded-full mx-auto flex items-center justify-center text-[20px] font-extrabold" style={{ background: 'var(--brand)', color: '#fff' }}>DK</div>
              <div className="font-extrabold text-[15px] mt-2" style={{ color: 'var(--brand-ink)' }}>{DEV_NAME}</div>
              <div className="text-[11.5px] font-semibold mt-0.5" style={{ color: 'var(--brand-ink)' }}>{tr('Développeur de PHARMACIE BELLAMIE')}</div>
            </div>
            <div className="space-y-2.5 text-[12.5px]">
              <a href={`mailto:${DEV_EMAIL}`} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 border hover:border-[var(--brand)] transition" style={{ borderColor: 'var(--border)' }}>
                <Mail size={15} style={{ color: 'var(--brand)' }} />
                <span className="min-w-0"><span className="block muted text-[10.5px] font-bold uppercase tracking-wide">E-mail</span><span className="font-semibold break-all">{DEV_EMAIL}</span></span>
              </a>
              <a href={`tel:${DEV_PHONE}`} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 border hover:border-[var(--brand)] transition" style={{ borderColor: 'var(--border)' }}>
                <Phone size={15} style={{ color: 'var(--brand)' }} />
                <span><span className="block muted text-[10.5px] font-bold uppercase tracking-wide">{tr('Téléphone')}</span><span className="font-semibold">{DEV_PHONE_DISPLAY}</span></span>
              </a>
            </div>
            <p className="muted text-[11.5px] leading-relaxed mt-3 mb-0">
              {tr('Pour toute question, assistance technique ou demande d’évolution, contactez le développeur.')}
            </p>
          </div>

          {/* Raccourci aide */}
          <div className="card card-pad">
            <div className="flex items-center gap-2 mb-2">
              <BookOpen size={17} style={{ color: 'var(--brand)' }} />
              <h2 className="font-extrabold text-[14.5px] m-0">{tr('Besoin d’aide ?')}</h2>
            </div>
            <p className="muted text-[12.5px] leading-relaxed m-0 mb-3">{tr('Consultez le centre d’aide pour les premiers pas, les pannes courantes et les raccourcis.')}</p>
            <Link to="/help" className="btn btn-secondary btn-sm w-full justify-center"><BookOpen size={14} /> {tr('Ouvrir le centre d’aide')}</Link>
          </div>

          <div className="muted text-[11px] text-center leading-relaxed">
            PHARMACIE BELLAMIE · {tr('Version')} {APP_VERSION}<br />© 2026 {DEV_NAME}. {tr('Tous droits réservés.')}
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 border-b" style={{ borderColor: 'var(--border)' }}>
      <span className="muted">{label}</span>
      <span className="font-semibold text-right">{value}</span>
    </div>
  );
}

