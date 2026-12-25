import type {
  Branch,
  SiteCmsConfig,
  SiteCmsCustomModule,
  SiteCmsCustomModuleItem,
  SiteCmsFooterColumn,
  SiteCmsMeta,
  SiteCmsModuleLayout,
  SiteCmsModulePlacement,
  SiteCmsModuleTheme,
  SiteCmsMonetization,
  SiteCmsNavItem,
  SiteCmsPageSlug,
  SiteCmsSocialItem,
} from './types.ts';

export const DEFAULT_ADSENSE_CLIENT_ID = 'ca-pub-4669817102911822';
export const DEFAULT_ADS_TXT = 'google.com, pub-4669817102911822, DIRECT, f08c47fec0942fa0';

export function sanitizeSafeUrl(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  if (trimmed.startsWith('#')) return trimmed;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('tel:')
  ) {
    return trimmed;
  }
  return fallback;
}

export function createDefaultSiteCms(): SiteCmsConfig {
  return {
    header: {
      companyName: 'NexGen Telecommunication Pvt Ltd',
      tagline: 'NexGen Telecommunication Pvt Ltd · Multi-City Regional Optical Network',
      statusBadgeText: '99.9% Core',
      customerPortalLabel: 'Customer Portal',
      logoUrl: '/brand/nexgen-logo-horizontal.png',
      topNavItems: [
        { slug: 'home', label: 'Home', enabled: true },
        { slug: 'packages', label: 'Packages', enabled: true },
        { slug: 'coverage', label: 'Coverage', enabled: true },
        { slug: 'business', label: 'Business', enabled: true },
        { slug: 'services', label: 'Services', enabled: true },
        { slug: 'contact', label: 'Contact', enabled: true },
      ],
    },
    hero: {
      title: 'Dedicated fiber broadband, enterprise DIA & custom software.',
      subtitle:
        'Regional optical fiber infrastructure across 10+ branches delivering symmetric FTTH broadband, dedicated DIA bandwidth, custom business software, and website development with local engineering support.',
      primaryCtaLabel: 'Check Area Availability',
      secondaryCtaLabel: 'Explore Packages',
      imageUrl: '/src/assets/images/hero_fiber_network_1797852924520.jpg',
    },
    homeSections: {
      whoWeAre: {
        eyebrow: 'Who We Are',
        cardTitle: 'Optical precision and digital solutions across multiple cities.',
        cardDescription:
          'Operating an expanding multi-branch GPON and enterprise optical footprint with regional network hubs, local engineering teams, and an in-house software studio.',
        heading: 'Independent Branches Governed by Unified Engineering Standards',
        body: 'Unlike resellers operating over congested wireless links, NexGen builds and maintains dedicated ADSS optical backbones, district OLT PoPs, and dual-10G uplink rings. Each regional branch staffs its own splicing team and local billing desk so faults are resolved directly at your street enclosure—while our digital division builds custom business software and websites.',
        pillars: [
          {
            title: 'Multi-Branch Architecture',
            description:
              'Dedicated branch prefixing, local WhatsApp desks, and branch-owned inventory stocking GPON ONUs and enterprise routers across every city we serve.',
          },
          {
            title: 'Instant RADIUS & Digital Billing',
            description:
              'Every payment via digital wallets or bank IBFT synchronizes live with Cisco ASR & MikroTik CCR routers via CoA in under 30 seconds.',
          },
        ],
        ctaLabel: 'Read Our Company Profile',
      },
      counters: {
        branchCountLabel: 'Regional Operating Branches',
        premisesCountLabel: 'Fiber-Ready Premises',
        customStats: [
          { value: '< 30s', label: 'RADIUS Auto-Recharge Activation', accent: 'gold' },
          { value: '24/7', label: 'Local NOC & WhatsApp Support', accent: 'light' },
        ],
      },
      whatWeAreDoing: {
        eyebrow: 'What We Are Doing',
        heading: 'Fiber Connectivity, Enterprise DIA & Custom Software',
        subheading:
          'From ADSS optical rollouts and dedicated bandwidth circuits to custom business software and responsive website development.',
        pillars: [
          {
            iconKey: 'network',
            title: 'FTTH Optical Rollouts',
            description:
              'High-density 24-core ADSS backbone strings and OTDR-certified FAT splitters extending deep into residential blocks and growing communities.',
          },
          {
            iconKey: 'server',
            title: 'Enterprise Core & DIA',
            description:
              'Dedicated 1:1 DIA bandwidth, dual-homed BGP uplinks, static IPv4 blocks, and PTR reverse DNS. Inquiries: info@nexgentele.com.',
          },
          {
            iconKey: 'cpu',
            title: 'Automated RADIUS Control',
            description:
              'Direct MikroTik RouterOS & Cisco ASR AAA synchronization handles speed boosts, expiry cuts, and instant recharge callbacks.',
          },
          {
            iconKey: 'code',
            title: 'Custom Software & Websites',
            description:
              'Tailored ERP, billing, inventory, clinic/school management software, and fast corporate websites built for modern businesses.',
          },
        ],
      },
      ourProducts: {
        eyebrow: 'Our Products',
        heading: 'Connectivity, Enterprise & Digital Solutions Portfolio',
        ctaLabel: 'View Services Catalogue',
        cards: [
          {
            iconKey: 'wifi',
            title: 'NexGen Domestic Fiber',
            description:
              'Diamond 4 Mbps to 20 Mbps symmetric residential GPON broadband starting from PKR 1,300/month with unlimited data.',
            linkSlug: 'packages',
            linkLabel: 'View Domestic Plans',
            darkTheme: false,
          },
          {
            iconKey: 'globe',
            title: 'NexGen Business & DIA',
            description:
              'True 10 Mbps to 100 Mbps commercial tiers plus custom Dedicated Internet Access (DIA) bandwidth via info@nexgentele.com.',
            linkSlug: 'business',
            linkLabel: 'Explore Business & DIA',
            darkTheme: true,
          },
          {
            iconKey: 'code',
            title: 'Custom Software & Websites',
            description:
              'Bespoke business software, web applications, e-commerce platforms, and responsive company websites engineered to order.',
            linkSlug: 'services',
            linkLabel: 'Explore Software Services',
            darkTheme: false,
          },
          {
            iconKey: 'shield',
            title: 'Managed CPE & Portals',
            description:
              'Carrier-tested GPON terminals, MikroTik enterprise routers, subscriber billing portals, and instant digital recharge.',
            linkSlug: 'hardware',
            linkLabel: 'View Hardware Schedule',
            darkTheme: false,
          },
        ],
      },
      availabilityChecker: {
        eyebrow: 'Optical Coverage Verification',
        title: 'Select city to check your area',
        subtitle:
          'Step 1: Choose your city to unlock active optical fiber sectors, live capacity, and expansion timelines.',
        mapHeading: 'Interactive Multi-City Fiber Coverage Map',
      },
    },
    subpages: {
      coverage: {
        eyebrow: 'Optical Footprint & Rollout',
        title: 'Coverage Areas Across Regional Branches',
        description:
          'Select your city first to inspect live GPON sectors, serviced housing blocks, and scheduled ADSS fiber expansion.',
      },
      packages: {
        eyebrow: 'FTTH Tariff Directory',
        title: 'Internet Packages & Fiber Plans',
        description:
          'Official NexGen Domestic (Diamond Series) and NexGen Business (True Series) broadband packages synced with real-time MikroTik and Cisco RADIUS policies.',
        domesticHeading: 'NexGen Domestic',
        domesticSubtitle: 'Diamond Series — Reliable unlimited home fiber broadband plans.',
        businessHeading: 'NexGen Business',
        businessSubtitle: 'True Series — High-priority optical bandwidth built for offices and enterprises.',
        domesticOtcNote: '* OTC (One-Time Installation & Hardware Charges) will be charged accordingly.',
        businessOtcNote: '* OTC (One-Time Installation, Router & Deployment Charges) will be charged accordingly.',
        cardCtaLabel: 'Request Connection',
        priceUnitLabel: 'PKR / month',
        diaTitle: 'Dedicated Bandwidth (DIA) Available',
        diaDescription:
          'Need 1:1 uncontended Dedicated Internet Access (DIA), custom CIR capacity, BGP peering, or static IPv4 blocks for your enterprise, campus, or ISP?',
        diaContactEmail: 'info@nexgentele.com',
        diaButtonLabel: 'Contact for DIA Quote',
      },
      register: {
        eyebrow: 'My NexGen · New Connection Request',
        title: 'New Connection Request Form',
        description:
          'Submit your personal details, preferred package, and CNIC verification online for fast branch approval and installation.',
        enableExternalEmbed: false,
        externalEmbedUrl: 'https://ncr.nexgentele.com',
        embedTitle: 'Official External NCR Portal (ncr.nexgentele.com)',
        embedDescription:
          'You can also open the external NCR portal in a new tab if preferred. Our built-in form below submits directly into the branch & admin panel.',
        embedHeightPx: 760,
        showLocalRegistrationForm: true,
        localFormHeading: 'Create Customer Portal Account (Optional Direct Login)',
      },
      about: {
        eyebrow: 'Explore · Who We Are',
        title: 'About NexGen Telecommunication Pvt Ltd',
        description:
          'Building carrier-grade regional optical fiber networks, dedicated DIA backbones, and custom business software across multiple cities and towns.',
        storyHeading: 'Engineering-Led Connectivity & Digital Transformation',
        storyParagraphs: [
          'NexGen Telecommunication was founded to replace fragile aerial copper and congested wireless relays with end-to-end GPON and active Ethernet optical distribution. Every branch operates as a self-contained operational unit with its own OLT racks, redundant 10G backhaul, MikroTik/Cisco BRAS routers, and full-time field splicing specialists.',
          'Across our growing multi-city branch footprint, our centralized billing and FreeRADIUS CoA engine ensures zero manual delays—when a subscriber pays via digital wallet or IBFT, line speed and expiry update automatically in under 30 seconds.',
          'Beyond connectivity, our software engineering division delivers custom business management software, automated portals, and high-converting websites tailored for regional enterprises.',
        ],
        highlights: [
          {
            title: 'Multi-Branch Resilience',
            text: 'Dual-homed BGP uplinks and protected SFP+ ring topologies connect every regional branch node.',
          },
          {
            title: 'Transparent Operations',
            text: 'Unified tax-compliant invoicing, WhatsApp notices, and branch-level hardware warranty.',
          },
          {
            title: 'Custom Software & Web Engineering',
            text: 'Full-stack business automation tools, ERPs, APIs, and responsive corporate websites delivered end-to-end.',
          },
        ],
      },
      business: {
        eyebrow: 'Explore · Enterprise Solutions',
        title: 'NexGen Business, DIA & Custom Software',
        description:
          'Carrier-grade optical access, 1:1 Dedicated Internet Access (DIA) bandwidth, custom enterprise software, and website development.',
        ctaTitle: 'Need Dedicated DIA Bandwidth or Custom Software?',
        ctaSubtitle:
          'Email our enterprise engineering desk at info@nexgentele.com for DIA bandwidth quotes, SLA circuits, or custom software and website proposals.',
        ctaButtonLabel: 'Request Feasibility Survey',
        items: [
          {
            title: 'Dedicated Internet Access (DIA)',
            spec: '1:1 Contention · info@nexgentele.com',
            desc: 'Symmetric dedicated optical circuits tailored for hospitals, diagnostic labs, banks, campuses, and corporate offices with 99.9% SLA.',
          },
          {
            title: 'True Series Business Broadband',
            spec: 'True 10 Mbps – True 100 Mbps',
            desc: 'High-priority fiber plans from PKR 2,800 to PKR 12,000/month with unlimited data and responsive branch technical support.',
          },
          {
            title: 'Custom Business Software Development',
            spec: 'ERP · Billing · Automation',
            desc: 'Bespoke desktop and cloud software for retail, healthcare, education, ISPs, and distribution businesses with role-based access and reporting.',
          },
          {
            title: 'Website & Web App Development',
            spec: 'Responsive · SEO-Ready',
            desc: 'Modern corporate websites, customer self-service portals, booking platforms, and e-commerce stores designed for speed and conversion.',
          },
          {
            title: 'Static IPv4 & Reverse DNS (PTR)',
            spec: '/30 & /29 Routed Subnets',
            desc: 'Clean public IPv4 blocks for ERP servers, PACS medical imaging, remote VPN concentrators, and mail relays.',
          },
          {
            title: 'Branch-to-HQ Layer 2 MPLS / VLAN',
            spec: 'Private Point-to-Multipoint',
            desc: 'Connect regional retail branches and warehouses directly to your central head office over isolated optical tunnels.',
          },
        ],
      },
      services: {
        eyebrow: 'Explore · Services Catalogue',
        title: 'Telecommunication & Digital Services Catalogue',
        description:
          'Optical fiber broadband, Dedicated Bandwidth (DIA), custom business software, website development, and managed network infrastructure.',
        ctaTitle: 'Ready to launch your network or custom software project?',
        ctaSubtitle:
          'Contact our engineering desk at info@nexgentele.com or register a new connection request online.',
        ctaButtonLabel: 'Schedule Technical Survey',
        items: [
          {
            title: 'NexGen Domestic & Business Fiber',
            spec: 'Diamond 4–20M · True 10–100M',
            desc: 'Low-latency GPON home and commercial broadband with dual-band ONT hardware and unlimited monthly data.',
          },
          {
            title: 'Dedicated Bandwidth (DIA)',
            spec: 'Contact info@nexgentele.com',
            desc: 'Guaranteed CIR uncontended optical throughput with BGP routing, static IPv4 allocation, and priority SLA restoration.',
          },
          {
            title: 'Custom Software Development',
            spec: 'Tailored Business Systems',
            desc: 'End-to-end engineering for billing systems, CRMs, inventory managers, HR portals, and custom API integrations.',
          },
          {
            title: 'Website & Portal Development',
            spec: 'Modern Web Engineering',
            desc: 'Fast, mobile-first business websites, online forms, payment gateway integrations, and CMS-powered web platforms.',
          },
          {
            title: 'Managed Cloud & CCTV Backhaul',
            spec: 'NVR & Branch Aggregation',
            desc: 'Dedicated upstream profiles tuned for continuous HD surveillance feeds and cloud backup replication.',
          },
          {
            title: 'RADIUS Auto-Recharge Billing',
            spec: '< 30s CoA Provisioning',
            desc: 'Automated PPPoE/Hotspot authorization linked directly with digital wallets and IBFT confirmation.',
          },
        ],
      },
      offers: {
        eyebrow: 'Explore · Promotions',
        title: 'Current Fiber Offers & Business Rebates',
        description:
          'Seasonal branch incentives, waived setup programs, and bundled software + connectivity discounts across our regional network.',
        items: [
          {
            title: 'Zero Installation Fee on Enterprise & DIA',
            badge: 'Business Offer',
            details:
              'Standard installation fee waived for qualifying corporate, clinic, and school dedicated fiber activations. Contact info@nexgentele.com.',
          },
          {
            title: 'Instant Wallet Auto-Extension Bonus',
            badge: 'Digital Billing',
            details:
              'Pay any monthly invoice 3 days before due date via Customer Portal to maintain continuous zero-interruption RADIUS uptime.',
          },
          {
            title: 'Website & Custom Software Bundle',
            badge: 'Digital Solutions',
            details:
              'Business True & DIA subscribers qualify for priority onboarding and bundled pricing on custom business software and websites.',
          },
        ],
      },
      blog: {
        eyebrow: 'Explore · Engineering Journal',
        title: 'NexGen Fiber & Technology Blog',
        description:
          'Field deployment updates, network engineering notes, software case studies, and multi-city expansion milestones.',
        posts: [
          {
            date: 'December 2026',
            tag: 'Network Rollout',
            title: 'Scaling 24-Core ADSS Optical Distribution Across New District Sectors',
            summary:
              'How our regional engineering units deploy outdoor FAT enclosures and OTDR-certified splitters to light up new residential and commercial corridors.',
          },
          {
            date: 'December 2026',
            tag: 'Core Infrastructure',
            title: 'Zero-Touch Auto-Recharge with MikroTik CCR & Cisco ASR CoA',
            summary:
              'Inside our sub-30-second payment reconciliation pipeline linking digital wallet callbacks directly to FreeRADIUS CoA.',
          },
          {
            date: 'November 2026',
            tag: 'Software Engineering',
            title: 'Building Custom ERP & Website Platforms for Growing Regional Businesses',
            summary:
              'How our software team helps clinics, distributors, and retail chains streamline invoicing, inventory, and online customer requests.',
          },
        ],
      },
      careers: {
        eyebrow: 'Work With Us',
        title: 'Careers at NexGen Telecommunication',
        description:
          'Join our network engineers, field splicing specialists, software developers, and regional branch teams.',
        roles: [
          {
            title: 'Optical Fiber Fusion Splicer & Lineman',
            location: 'Regional Branch Field Ops',
            type: 'Full-Time · Field Ops',
            details:
              'Operate OTDR and fusion splicers, terminate FAT/ODF enclosures, and install GPON drop cables.',
          },
          {
            title: 'NOC & MikroTik / FreeRADIUS Engineer',
            location: 'Central Head Office',
            type: 'Full-Time · Core Engineering',
            details:
              'Manage CCR PPPoE concentrators, Cisco ASR CoA policies, and proactive optical attenuation monitoring.',
          },
          {
            title: 'Full-Stack Software & Web Developer',
            location: 'Head Office / Hybrid',
            type: 'Full-Time · Digital Division',
            details:
              'Build custom business software, REST APIs, billing automation tools, and responsive client websites.',
          },
        ],
      },
      contact: {
        eyebrow: 'Support & Regional Desks',
        title: 'Branch Offices & Direct Support',
        description:
          'Every NexGen branch maintains a walk-in billing desk, WhatsApp Business line, and dedicated local splicing crew. For DIA & software inquiries, email info@nexgentele.com.',
        nocTitle: '24/7 Core NOC, DIA & Software Desk',
        nocDescription:
          'Subscribers can open optical health tickets or chat live with engineers from the Customer Portal. For Dedicated Bandwidth (DIA), custom software, or website development contact info@nexgentele.com.',
        fieldImageUrl: '/src/assets/images/fiber_field_ops_1797852925389.jpg',
      },
      manuals: {
        eyebrow: 'Support · Technical Documentation',
        title: 'ONT & Router Manuals',
        description:
          'Practical hardware installation guides, optical LED diagnostics, and Wi-Fi placement recommendations.',
        guides: [
          {
            title: 'ZTE F660 Dual-Band GPON ONT Quick Setup',
            steps: [
              'Verify the green PON indicator stays solid (blinking green indicates optical sync; red LOS indicates fiber patch cord looseness).',
              'Avoid sharp bends tighter than 3 cm on the yellow/blue SC-APC optical patch cord.',
              'Connect to the 5 GHz SSID printed on the underside label for maximum throughput.',
            ],
          },
          {
            title: 'MikroTik hAP ac2 Enterprise Router Guidelines',
            steps: [
              'Port Ether1 is reserved for WAN / ONT bridge uplink; Ports Ether2–Ether5 serve local wired LAN switches.',
              'Keep router firmware updated via your Customer Portal support ticket before changing bridge VLAN settings.',
            ],
          },
        ],
      },
      hardware: {
        eyebrow: 'Support · Transparent Schedule',
        title: 'Hardware & Installation Charges',
        description:
          'Standardized CPE equipment, drop-cable allowances, and optical terminal pricing across all NexGen branches.',
        rows: [
          {
            item: 'GPON Dual-Band ONU (ZTE F660 / Equiv.)',
            price: 'PKR 4,800',
            notes: '1-Year Branch Replacement Warranty',
          },
          {
            item: 'Standard Home Fiber Setup & Splicing',
            price: 'PKR 2,000 – 2,500',
            notes: 'Includes up to 150m drop fiber & SC-APC termination',
          },
          {
            item: 'Enterprise & DIA Setup',
            price: 'Custom / Waived',
            notes: 'Contact info@nexgentele.com for site survey quote',
          },
          {
            item: 'MikroTik hAP ac2 Enterprise CPE Router',
            price: 'PKR 14,500',
            notes: 'Optional commercial dual-band routing',
          },
          {
            item: 'Extra 2-Core FTTH Drop Fiber (Beyond 150m)',
            price: 'PKR 35 / meter',
            notes: 'Metered only where pole distance exceeds 150m',
          },
        ],
      },
      payments: {
        eyebrow: 'Support · Instant Auto-Recharge',
        title: 'Payment Options & Billing Channels',
        description:
          'Settle monthly fiber invoices anytime with automated RADIUS line renewal and instant digital receipts.',
        methods: [
          {
            title: 'JazzCash Mobile Wallet & Till',
            desc: 'Pay directly inside the Customer Portal or enter your NexGen Invoice Number via JazzCash app for automatic RADIUS extension.',
          },
          {
            title: 'EasyPaisa Digital Billing',
            desc: 'Instant merchant verification triggers FreeRADIUS CoA recharge in under 30 seconds with WhatsApp receipt confirmation.',
          },
          {
            title: 'Bank IBFT & Local Branch Cash Desk',
            desc: 'Transfer to your regional branch IBAN listed on every monthly PDF invoice or visit any NexGen branch walk-in desk.',
          },
        ],
      },
      faqs: {
        eyebrow: 'Support · Knowledge Base',
        title: 'Frequently Asked Questions',
        description:
          'Clear answers on fiber installation timelines, DIA bandwidth, custom software, billing, and CPE hardware.',
        items: [
          {
            q: 'How fast is my connection restored after paying an overdue invoice?',
            a: 'Payments verified through the Customer Portal (JazzCash or EasyPaisa) trigger automated MikroTik/Cisco RADIUS CoA provisioning within 30 seconds.',
          },
          {
            q: 'How long does a new FTTH installation take once my area is live?',
            a: 'In active optical sectors served by any regional NexGen branch, drop splicing and ONU activation typically complete within 24–48 hours of branch approval.',
          },
          {
            q: 'How do I request Dedicated Bandwidth (DIA)?',
            a: 'For Dedicated Internet Access (DIA) bandwidth quotes, SLA guarantees, or BGP peering, email info@nexgentele.com with your location and required capacity.',
          },
          {
            q: 'Do you build custom software and business websites?',
            a: 'Yes. NexGen builds bespoke business management software, billing systems, web applications, and responsive corporate websites. Contact info@nexgentele.com to discuss your project.',
          },
          {
            q: 'Do you provide static IPv4 addresses for CCTV or medical labs?',
            a: 'Yes, routed static IPv4 addresses and custom PTR DNS entries are available on Business & DIA packages.',
          },
        ],
      },
      security: {
        eyebrow: 'Support · Trust & Assurance',
        title: 'Network Security Advisory',
        description:
          'Infrastructure hardening practices, subscriber isolation, and responsible vulnerability disclosure.',
        heading: 'Subscriber & Core Infrastructure Safeguards',
        paragraphs: [
          'NexGen enforces L2 client port isolation on all GPON OLTs, encrypted RADIUS CoA secrets per branch NAS router, and role-segmented staff access logs.',
          'Customers are encouraged to change default Wi-Fi passphrases immediately after ONT installation and never share portal passwords over unverified channels.',
        ],
      },
      privacy: {
        eyebrow: 'Legal · Data Protection',
        title: 'Privacy Policy',
        description:
          'How NexGen Telecommunication collects, protects, and retains subscriber KYC and billing records.',
        heading: 'Subscriber Information & Regulatory Compliance',
        paragraphs: [
          'Subscriber identification details (full name, CNIC, installation address, and mobile number) are collected solely for lawful telecom service provisioning, Pakistan Telecommunication Authority (PTA) compliance, monthly tax invoicing, and automated RADIUS session accounting.',
          'Payment gateway tokens and portal passwords are stored using salted cryptographic hashes and never sold or shared with third-party advertising brokers.',
        ],
      },
      terms: {
        eyebrow: 'Legal · Service Agreement',
        title: 'Terms & Conditions',
        description:
          'Standard subscription, installation, billing, acceptable use, and service termination terms for NexGen Telecommunication services.',
        heading: 'Subscriber Service Terms & Conditions',
        paragraphs: [
          '1. Service Agreement: By submitting a New Connection Request or activating service, you agree to subscribe to NexGen Telecommunication internet services subject to optical coverage verification and branch feasibility approval.',
          '2. Installation & OTC: One-Time Charges (OTC), hardware fees, and extra drop-cable charges beyond standard allowance apply according to premises location and selected tier.',
          '3. Payment Terms: All monthly subscription and applicable taxes are payable in advance. Late payments may result in automated RADIUS suspension or reconnection charges.',
          '4. Service Quality & Maintenance: NexGen strives to maintain stable speeds, low latency, and prompt local support. Planned maintenance or upstream fiber cuts may temporarily affect availability.',
          '5. Data Privacy & Regulatory Compliance: Your personal information, CNIC copies, and contact details are securely stored for PTA compliance, billing, and installation verification only.',
          '6. Termination & Equipment: Either party may terminate the service with prior written notice after clearing any outstanding balance and returning company-owned CPE equipment where applicable.',
        ],
      },
      hse: {
        eyebrow: 'Legal · Occupational Safety',
        title: 'Health, Safety & Environment (HSE) Policy',
        description:
          'Mandatory safety standards governing aerial ADSS stringing, ladder/pole operations, and optical laser termination.',
        heading: 'Field Crew & Optical Safety Standards',
        bullets: [
          'All field splicing units enforce insulated PPE, safety harnesses for elevated pole clamping, and minimum clearance from 11kV distribution lines.',
          'Optical glass fiber offcuts from fusion splicing are collected in sealed sharps containers—never left inside residential premises.',
          'All backup LiFePO4 battery banks at district OLT nodes undergo quarterly thermal and isolation inspections.',
        ],
        auditNote:
          'Audited regularly across all active NexGen Telecommunication regional branches and field units.',
      },
    },
    footer: {
      bio: 'NexGen Telecommunication Pvt Ltd is a multi-city optical fiber internet and digital solutions provider—delivering Diamond domestic broadband, True business fiber, Dedicated DIA bandwidth (info@nexgentele.com), custom software, and website development.',
      logoUrl: '/brand/nexgen-logo-horizontal.png',
      copyrightText: '© 2026 NexGen Telecommunication Pvt Ltd. All rights reserved.',
      bottomRightText: '',
      connectTitle: 'Connect',
      columns: [
        {
          id: 'explore',
          title: 'Explore',
          links: [
            { id: 'about', label: 'About', targetType: 'page', targetValue: 'about', enabled: true },
            { id: 'blog', label: 'Blog', targetType: 'page', targetValue: 'blog', enabled: true },
            { id: 'business', label: 'Business & DIA', targetType: 'page', targetValue: 'business', enabled: true },
            { id: 'offers', label: 'Offers', targetType: 'page', targetValue: 'offers', enabled: true },
            { id: 'coverage', label: 'Coverage Areas', targetType: 'page', targetValue: 'coverage', enabled: true },
            { id: 'packages', label: 'Internet Packages', targetType: 'page', targetValue: 'packages', enabled: true },
            { id: 'services', label: 'Services & Software', targetType: 'page', targetValue: 'services', enabled: true },
          ],
        },
        {
          id: 'work_with_us',
          title: 'Work with us',
          links: [
            { id: 'careers', label: 'Careers', targetType: 'page', targetValue: 'careers', enabled: true },
          ],
        },
        {
          id: 'support',
          title: 'Support',
          links: [
            { id: 'contact', label: 'Contact', targetType: 'page', targetValue: 'contact', enabled: true },
            { id: 'manuals', label: 'Manuals', targetType: 'page', targetValue: 'manuals', enabled: true },
            { id: 'hardware', label: 'Hardware Charges', targetType: 'page', targetValue: 'hardware', enabled: true },
            { id: 'payments', label: 'Payment Options', targetType: 'page', targetValue: 'payments', enabled: true },
            { id: 'faqs', label: 'FAQs', targetType: 'page', targetValue: 'faqs', enabled: true },
            { id: 'security', label: 'Security Advisory', targetType: 'page', targetValue: 'security', enabled: true },
          ],
        },
        {
          id: 'my_nexgen',
          title: 'My NexGen',
          links: [
            { id: 'register', label: 'New Connection', targetType: 'page', targetValue: 'register', enabled: true },
            { id: 'portal', label: 'Log in', targetType: 'portal', targetValue: '/portal', enabled: true },
          ],
        },
        {
          id: 'legal',
          title: 'Legal',
          links: [
            { id: 'privacy', label: 'Privacy Policy', targetType: 'page', targetValue: 'privacy', enabled: true },
            { id: 'terms', label: 'Terms & Conditions', targetType: 'page', targetValue: 'terms', enabled: true },
            { id: 'hse', label: 'HSE Policy', targetType: 'page', targetValue: 'hse', enabled: true },
          ],
        },
      ],
      socialLinks: [
        { id: 'facebook', label: 'NexGen on Facebook', badgeText: 'f', url: 'https://facebook.com', enabled: true },
        { id: 'instagram', label: 'NexGen on Instagram', badgeText: 'ig', url: 'https://instagram.com', enabled: true },
        { id: 'youtube', label: 'NexGen on YouTube', badgeText: 'YT', url: 'https://youtube.com', enabled: true },
        { id: 'x', label: 'NexGen on X', badgeText: 'X', url: '', enabled: false },
        { id: 'linkedin', label: 'NexGen on LinkedIn', badgeText: 'in', url: '', enabled: false },
        { id: 'whatsapp', label: 'NexGen WhatsApp Support', badgeText: 'WA', url: '', enabled: false },
      ],
    },
    meta: {
      version: '1.0.0',
      lastReleaseNote: 'Initial multi-branch CMS baseline configuration.',
      updatedAt: new Date(0).toISOString(),
      updatedBy: 'System Default',
    },
    customModules: [],
    monetization: {
      enabled: true,
      clientId: DEFAULT_ADSENSE_CLIENT_ID,
      autoAdsEnabled: true,
      showManualSlots: true,
      homeSlotId: '',
      packagesSlotId: '',
      subpageSlotId: '',
      adsTxtContent: DEFAULT_ADS_TXT,
    },
  };
}

function asStr(val: unknown, fallback: string): string {
  return typeof val === 'string' ? val : fallback;
}

function asNum(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function asStrArr(val: unknown, fallback: string[]): string[] {
  if (!Array.isArray(val)) return [...fallback];
  return val.filter((v): v is string => typeof v === 'string');
}

const VALID_PAGE_SLUGS = new Set<string>([
  'home',
  'about',
  'blog',
  'business',
  'offers',
  'coverage',
  'packages',
  'services',
  'careers',
  'contact',
  'manuals',
  'hardware',
  'payments',
  'faqs',
  'security',
  'register',
  'privacy',
  'terms',
  'hse',
]);

function asPageSlug(val: unknown, fallback: SiteCmsPageSlug): SiteCmsPageSlug {
  if (typeof val === 'string' && VALID_PAGE_SLUGS.has(val)) {
    return val as SiteCmsPageSlug;
  }
  return fallback;
}

function sanitizeNavItems(input: unknown, fallback: SiteCmsNavItem[]): SiteCmsNavItem[] {
  if (!Array.isArray(input) || input.length === 0) return fallback;
  return input
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      slug: asPageSlug(item.slug, fallback[idx]?.slug ?? 'home'),
      label: asStr(item.label, fallback[idx]?.label ?? 'Page'),
      enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
    }));
}

function sanitizeFooterColumns(
  input: unknown,
  fallback: SiteCmsFooterColumn[]
): SiteCmsFooterColumn[] {
  if (!Array.isArray(input)) return fallback;
  return input
    .filter((col): col is Record<string, unknown> => Boolean(col && typeof col === 'object'))
    .map((col, idx) => {
      const defCol = fallback[idx];
      const rawLinks = Array.isArray(col.links) ? col.links : [];
      const links = rawLinks
        .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === 'object'))
        .map((l, lIdx) => {
          const rawType = asStr(l.targetType, 'page');
          const targetType: 'page' | 'portal' | 'external' =
            rawType === 'portal' || rawType === 'external' ? rawType : 'page';
          const rawTarget = asStr(l.targetValue, 'home');
          const targetValue =
            targetType === 'external'
              ? sanitizeSafeUrl(rawTarget, '#')
              : targetType === 'portal'
                ? '/portal'
                : asPageSlug(rawTarget, 'home');
          return {
            id: asStr(l.id, `link-${idx}-${lIdx}`),
            label: asStr(l.label, 'Link'),
            targetType,
            targetValue,
            enabled: typeof l.enabled === 'boolean' ? l.enabled : true,
          };
        });
      return {
        id: asStr(col.id, defCol?.id ?? `col-${idx}`),
        title: asStr(col.title, defCol?.title ?? 'Links'),
        links,
      };
    });
}

function sanitizeSocialLinks(
  input: unknown,
  fallback: SiteCmsSocialItem[]
): SiteCmsSocialItem[] {
  if (!Array.isArray(input)) return fallback;
  return input
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .map((s, idx) => ({
      id: asStr(s.id, `social-${idx}`),
      label: asStr(s.label, 'Social'),
      badgeText: asStr(s.badgeText, '•').slice(0, 4),
      url: sanitizeSafeUrl(s.url, ''),
      enabled: typeof s.enabled === 'boolean' ? s.enabled : true,
    }));
}

export function sanitizeSiteCms(input: unknown): SiteCmsConfig {
  const def = createDefaultSiteCms();
  if (!input || typeof input !== 'object') return def;
  const src = input as Record<string, unknown>;
  const hdr = (src.header && typeof src.header === 'object' ? src.header : {}) as Record<string, unknown>;
  const hero = (src.hero && typeof src.hero === 'object' ? src.hero : {}) as Record<string, unknown>;
  const hs = (src.homeSections && typeof src.homeSections === 'object' ? src.homeSections : {}) as Record<string, unknown>;
  const who = (hs.whoWeAre && typeof hs.whoWeAre === 'object' ? hs.whoWeAre : {}) as Record<string, unknown>;
  const cnt = (hs.counters && typeof hs.counters === 'object' ? hs.counters : {}) as Record<string, unknown>;
  const doing = (hs.whatWeAreDoing && typeof hs.whatWeAreDoing === 'object' ? hs.whatWeAreDoing : {}) as Record<string, unknown>;
  const prod = (hs.ourProducts && typeof hs.ourProducts === 'object' ? hs.ourProducts : {}) as Record<string, unknown>;
  const avail = (hs.availabilityChecker && typeof hs.availabilityChecker === 'object' ? hs.availabilityChecker : {}) as Record<string, unknown>;
  const sub = (src.subpages && typeof src.subpages === 'object' ? src.subpages : {}) as Record<string, unknown>;
  const ftr = (src.footer && typeof src.footer === 'object' ? src.footer : {}) as Record<string, unknown>;

  const subSection = <K extends keyof SiteCmsConfig['subpages']>(key: K): Record<string, unknown> => {
    const val = sub[key as string];
    return (val && typeof val === 'object' ? val : {}) as Record<string, unknown>;
  };

  const sCov = subSection('coverage');
  const sPkg = subSection('packages');
  const sReg = subSection('register');
  const sAbt = subSection('about');
  const sBiz = subSection('business');
  const sSvc = subSection('services');
  const sOff = subSection('offers');
  const sBlg = subSection('blog');
  const sCar = subSection('careers');
  const sCon = subSection('contact');
  const sMan = subSection('manuals');
  const sHrd = subSection('hardware');
  const sPay = subSection('payments');
  const sFaq = subSection('faqs');
  const sSec = subSection('security');
  const sPrv = subSection('privacy');
  const sTrm = subSection('terms');
  const sHse = subSection('hse');

  return {
    header: {
      companyName: asStr(hdr.companyName, def.header.companyName),
      tagline: asStr(hdr.tagline, def.header.tagline),
      statusBadgeText: asStr(hdr.statusBadgeText, def.header.statusBadgeText),
      customerPortalLabel: asStr(hdr.customerPortalLabel, def.header.customerPortalLabel),
      logoUrl: sanitizeSafeUrl(hdr.logoUrl, def.header.logoUrl) || def.header.logoUrl,
      topNavItems: sanitizeNavItems(hdr.topNavItems, def.header.topNavItems),
    },
    hero: {
      title: asStr(hero.title, def.hero.title),
      subtitle: asStr(hero.subtitle, def.hero.subtitle),
      primaryCtaLabel: asStr(hero.primaryCtaLabel, def.hero.primaryCtaLabel),
      secondaryCtaLabel: asStr(hero.secondaryCtaLabel, def.hero.secondaryCtaLabel),
      imageUrl: sanitizeSafeUrl(hero.imageUrl, def.hero.imageUrl) || def.hero.imageUrl,
    },
    homeSections: {
      whoWeAre: {
        eyebrow: asStr(who.eyebrow, def.homeSections.whoWeAre.eyebrow),
        cardTitle: asStr(who.cardTitle, def.homeSections.whoWeAre.cardTitle),
        cardDescription: asStr(who.cardDescription, def.homeSections.whoWeAre.cardDescription),
        heading: asStr(who.heading, def.homeSections.whoWeAre.heading),
        body: asStr(who.body, def.homeSections.whoWeAre.body),
        pillars:
          Array.isArray(who.pillars) && who.pillars.length > 0
            ? who.pillars.map((p: Record<string, unknown>, i: number) => ({
                title: asStr(p?.title, def.homeSections.whoWeAre.pillars[i]?.title ?? 'Feature'),
                description: asStr(
                  p?.description,
                  def.homeSections.whoWeAre.pillars[i]?.description ?? ''
                ),
              }))
            : def.homeSections.whoWeAre.pillars,
        ctaLabel: asStr(who.ctaLabel, def.homeSections.whoWeAre.ctaLabel),
      },
      counters: {
        branchCountLabel: asStr(cnt.branchCountLabel, def.homeSections.counters.branchCountLabel),
        premisesCountLabel: asStr(
          cnt.premisesCountLabel,
          def.homeSections.counters.premisesCountLabel
        ),
        customStats:
          Array.isArray(cnt.customStats) && cnt.customStats.length > 0
            ? cnt.customStats.map((s: Record<string, unknown>, i: number) => ({
                value: asStr(s?.value, def.homeSections.counters.customStats[i]?.value ?? '99.9%'),
                label: asStr(s?.label, def.homeSections.counters.customStats[i]?.label ?? 'Uptime'),
                accent: s?.accent === 'light' ? 'light' : 'gold',
              }))
            : def.homeSections.counters.customStats,
      },
      whatWeAreDoing: {
        eyebrow: asStr(doing.eyebrow, def.homeSections.whatWeAreDoing.eyebrow),
        heading: asStr(doing.heading, def.homeSections.whatWeAreDoing.heading),
        subheading: asStr(doing.subheading, def.homeSections.whatWeAreDoing.subheading),
        pillars:
          Array.isArray(doing.pillars) && doing.pillars.length > 0
            ? doing.pillars.map((p: Record<string, unknown>, i: number) => ({
                iconKey:
                  p?.iconKey === 'server' ||
                  p?.iconKey === 'cpu' ||
                  p?.iconKey === 'wrench' ||
                  p?.iconKey === 'code'
                    ? p.iconKey
                    : 'network',
                title: asStr(
                  p?.title,
                  def.homeSections.whatWeAreDoing.pillars[i]?.title ?? 'Capability'
                ),
                description: asStr(p?.description, ''),
              }))
            : def.homeSections.whatWeAreDoing.pillars,
      },
      ourProducts: {
        eyebrow: asStr(prod.eyebrow, def.homeSections.ourProducts.eyebrow),
        heading: asStr(prod.heading, def.homeSections.ourProducts.heading),
        ctaLabel: asStr(prod.ctaLabel, def.homeSections.ourProducts.ctaLabel),
        cards:
          Array.isArray(prod.cards) && prod.cards.length > 0
            ? prod.cards.map((c: Record<string, unknown>, i: number) => ({
                iconKey:
                  c?.iconKey === 'globe' || c?.iconKey === 'shield' || c?.iconKey === 'code'
                    ? c.iconKey
                    : 'wifi',
                title: asStr(c?.title, def.homeSections.ourProducts.cards[i]?.title ?? 'Product'),
                description: asStr(c?.description, ''),
                linkSlug: asPageSlug(c?.linkSlug, 'packages'),
                linkLabel: asStr(c?.linkLabel, 'Learn More'),
                darkTheme: Boolean(c?.darkTheme),
              }))
            : def.homeSections.ourProducts.cards,
      },
      availabilityChecker: {
        eyebrow: asStr(avail.eyebrow, def.homeSections.availabilityChecker.eyebrow),
        title: asStr(avail.title, def.homeSections.availabilityChecker.title),
        subtitle: asStr(avail.subtitle, def.homeSections.availabilityChecker.subtitle),
        mapHeading: asStr(avail.mapHeading, def.homeSections.availabilityChecker.mapHeading),
      },
    },
    subpages: {
      coverage: {
        eyebrow: asStr(sCov.eyebrow, def.subpages.coverage.eyebrow),
        title: asStr(sCov.title, def.subpages.coverage.title),
        description: asStr(sCov.description, def.subpages.coverage.description),
      },
      packages: {
        eyebrow: asStr(sPkg.eyebrow, def.subpages.packages.eyebrow),
        title: asStr(sPkg.title, def.subpages.packages.title),
        description: asStr(sPkg.description, def.subpages.packages.description),
        domesticHeading: asStr(sPkg.domesticHeading, def.subpages.packages.domesticHeading),
        domesticSubtitle: asStr(sPkg.domesticSubtitle, def.subpages.packages.domesticSubtitle),
        businessHeading: asStr(sPkg.businessHeading, def.subpages.packages.businessHeading),
        businessSubtitle: asStr(sPkg.businessSubtitle, def.subpages.packages.businessSubtitle),
        domesticOtcNote: asStr(sPkg.domesticOtcNote, def.subpages.packages.domesticOtcNote),
        businessOtcNote: asStr(sPkg.businessOtcNote, def.subpages.packages.businessOtcNote),
        cardCtaLabel: asStr(sPkg.cardCtaLabel, def.subpages.packages.cardCtaLabel),
        priceUnitLabel: asStr(sPkg.priceUnitLabel, def.subpages.packages.priceUnitLabel),
        diaTitle: asStr(sPkg.diaTitle, def.subpages.packages.diaTitle),
        diaDescription: asStr(sPkg.diaDescription, def.subpages.packages.diaDescription),
        diaContactEmail: asStr(sPkg.diaContactEmail, def.subpages.packages.diaContactEmail),
        diaButtonLabel: asStr(sPkg.diaButtonLabel, def.subpages.packages.diaButtonLabel),
      },
      register: {
        eyebrow: asStr(sReg.eyebrow, def.subpages.register.eyebrow),
        title: asStr(sReg.title, def.subpages.register.title),
        description: asStr(sReg.description, def.subpages.register.description),
        enableExternalEmbed:
          typeof sReg.enableExternalEmbed === 'boolean'
            ? sReg.enableExternalEmbed
            : def.subpages.register.enableExternalEmbed,
        externalEmbedUrl:
          sanitizeSafeUrl(sReg.externalEmbedUrl, def.subpages.register.externalEmbedUrl) ||
          def.subpages.register.externalEmbedUrl,
        embedTitle: asStr(sReg.embedTitle, def.subpages.register.embedTitle),
        embedDescription: asStr(sReg.embedDescription, def.subpages.register.embedDescription),
        embedHeightPx: asNum(sReg.embedHeightPx, def.subpages.register.embedHeightPx, 420, 1400),
        showLocalRegistrationForm:
          typeof sReg.showLocalRegistrationForm === 'boolean'
            ? sReg.showLocalRegistrationForm
            : def.subpages.register.showLocalRegistrationForm,
        localFormHeading: asStr(sReg.localFormHeading, def.subpages.register.localFormHeading),
      },
      about: {
        eyebrow: asStr(sAbt.eyebrow, def.subpages.about.eyebrow),
        title: asStr(sAbt.title, def.subpages.about.title),
        description: asStr(sAbt.description, def.subpages.about.description),
        storyHeading: asStr(sAbt.storyHeading, def.subpages.about.storyHeading),
        storyParagraphs: asStrArr(sAbt.storyParagraphs, def.subpages.about.storyParagraphs),
        highlights:
          Array.isArray(sAbt.highlights) && sAbt.highlights.length > 0
            ? sAbt.highlights.map((h: Record<string, unknown>) => ({
                title: asStr(h?.title, 'Highlight'),
                text: asStr(h?.text, ''),
              }))
            : def.subpages.about.highlights,
      },
      business: {
        eyebrow: asStr(sBiz.eyebrow, def.subpages.business.eyebrow),
        title: asStr(sBiz.title, def.subpages.business.title),
        description: asStr(sBiz.description, def.subpages.business.description),
        ctaTitle: asStr(sBiz.ctaTitle, def.subpages.business.ctaTitle),
        ctaSubtitle: asStr(sBiz.ctaSubtitle, def.subpages.business.ctaSubtitle),
        ctaButtonLabel: asStr(sBiz.ctaButtonLabel, def.subpages.business.ctaButtonLabel),
        items:
          Array.isArray(sBiz.items) && sBiz.items.length > 0
            ? sBiz.items.map((it: Record<string, unknown>) => ({
                title: asStr(it?.title, 'Enterprise Service'),
                spec: asStr(it?.spec, ''),
                desc: asStr(it?.desc, ''),
              }))
            : def.subpages.business.items,
      },
      services: {
        eyebrow: asStr(sSvc.eyebrow, def.subpages.services.eyebrow),
        title: asStr(sSvc.title, def.subpages.services.title),
        description: asStr(sSvc.description, def.subpages.services.description),
        ctaTitle: asStr(sSvc.ctaTitle, def.subpages.services.ctaTitle),
        ctaSubtitle: asStr(sSvc.ctaSubtitle, def.subpages.services.ctaSubtitle),
        ctaButtonLabel: asStr(sSvc.ctaButtonLabel, def.subpages.services.ctaButtonLabel),
        items:
          Array.isArray(sSvc.items) && sSvc.items.length > 0
            ? sSvc.items.map((it: Record<string, unknown>) => ({
                title: asStr(it?.title, 'Telecom Service'),
                spec: asStr(it?.spec, ''),
                desc: asStr(it?.desc, ''),
              }))
            : def.subpages.services.items,
      },
      offers: {
        eyebrow: asStr(sOff.eyebrow, def.subpages.offers.eyebrow),
        title: asStr(sOff.title, def.subpages.offers.title),
        description: asStr(sOff.description, def.subpages.offers.description),
        items: Array.isArray(sOff.items)
          ? sOff.items.map((it: Record<string, unknown>) => ({
              title: asStr(it?.title, 'Promotion'),
              badge: asStr(it?.badge, 'Offer'),
              details: asStr(it?.details, ''),
            }))
          : def.subpages.offers.items,
      },
      blog: {
        eyebrow: asStr(sBlg.eyebrow, def.subpages.blog.eyebrow),
        title: asStr(sBlg.title, def.subpages.blog.title),
        description: asStr(sBlg.description, def.subpages.blog.description),
        posts: Array.isArray(sBlg.posts)
          ? sBlg.posts.map((p: Record<string, unknown>) => ({
              date: asStr(p?.date, ''),
              tag: asStr(p?.tag, 'Update'),
              title: asStr(p?.title, 'Post'),
              summary: asStr(p?.summary, ''),
            }))
          : def.subpages.blog.posts,
      },
      careers: {
        eyebrow: asStr(sCar.eyebrow, def.subpages.careers.eyebrow),
        title: asStr(sCar.title, def.subpages.careers.title),
        description: asStr(sCar.description, def.subpages.careers.description),
        roles: Array.isArray(sCar.roles)
          ? sCar.roles.map((r: Record<string, unknown>) => ({
              title: asStr(r?.title, 'Role'),
              location: asStr(r?.location, ''),
              type: asStr(r?.type, 'Full-Time'),
              details: asStr(r?.details, ''),
            }))
          : def.subpages.careers.roles,
      },
      contact: {
        eyebrow: asStr(sCon.eyebrow, def.subpages.contact.eyebrow),
        title: asStr(sCon.title, def.subpages.contact.title),
        description: asStr(sCon.description, def.subpages.contact.description),
        nocTitle: asStr(sCon.nocTitle, def.subpages.contact.nocTitle),
        nocDescription: asStr(sCon.nocDescription, def.subpages.contact.nocDescription),
        fieldImageUrl:
          sanitizeSafeUrl(sCon.fieldImageUrl, def.subpages.contact.fieldImageUrl) ||
          def.subpages.contact.fieldImageUrl,
      },
      manuals: {
        eyebrow: asStr(sMan.eyebrow, def.subpages.manuals.eyebrow),
        title: asStr(sMan.title, def.subpages.manuals.title),
        description: asStr(sMan.description, def.subpages.manuals.description),
        guides: Array.isArray(sMan.guides)
          ? sMan.guides.map((g: Record<string, unknown>) => ({
              title: asStr(g?.title, 'Guide'),
              steps: asStrArr(g?.steps, []),
            }))
          : def.subpages.manuals.guides,
      },
      hardware: {
        eyebrow: asStr(sHrd.eyebrow, def.subpages.hardware.eyebrow),
        title: asStr(sHrd.title, def.subpages.hardware.title),
        description: asStr(sHrd.description, def.subpages.hardware.description),
        rows: Array.isArray(sHrd.rows)
          ? sHrd.rows.map((r: Record<string, unknown>) => ({
              item: asStr(r?.item, 'Hardware'),
              price: asStr(r?.price, ''),
              notes: asStr(r?.notes, ''),
            }))
          : def.subpages.hardware.rows,
      },
      payments: {
        eyebrow: asStr(sPay.eyebrow, def.subpages.payments.eyebrow),
        title: asStr(sPay.title, def.subpages.payments.title),
        description: asStr(sPay.description, def.subpages.payments.description),
        methods: Array.isArray(sPay.methods)
          ? sPay.methods.map((m: Record<string, unknown>) => ({
              title: asStr(m?.title, 'Payment Method'),
              desc: asStr(m?.desc, ''),
            }))
          : def.subpages.payments.methods,
      },
      faqs: {
        eyebrow: asStr(sFaq.eyebrow, def.subpages.faqs.eyebrow),
        title: asStr(sFaq.title, def.subpages.faqs.title),
        description: asStr(sFaq.description, def.subpages.faqs.description),
        items: Array.isArray(sFaq.items)
          ? sFaq.items.map((f: Record<string, unknown>) => ({
              q: asStr(f?.q, 'Question'),
              a: asStr(f?.a, ''),
            }))
          : def.subpages.faqs.items,
      },
      security: {
        eyebrow: asStr(sSec.eyebrow, def.subpages.security.eyebrow),
        title: asStr(sSec.title, def.subpages.security.title),
        description: asStr(sSec.description, def.subpages.security.description),
        heading: asStr(sSec.heading, def.subpages.security.heading),
        paragraphs: asStrArr(sSec.paragraphs, def.subpages.security.paragraphs),
      },
      privacy: {
        eyebrow: asStr(sPrv.eyebrow, def.subpages.privacy.eyebrow),
        title: asStr(sPrv.title, def.subpages.privacy.title),
        description: asStr(sPrv.description, def.subpages.privacy.description),
        heading: asStr(sPrv.heading, def.subpages.privacy.heading),
        paragraphs: asStrArr(sPrv.paragraphs, def.subpages.privacy.paragraphs),
      },
      terms: {
        eyebrow: asStr(sTrm.eyebrow, def.subpages.terms.eyebrow),
        title: asStr(sTrm.title, def.subpages.terms.title),
        description: asStr(sTrm.description, def.subpages.terms.description),
        heading: asStr(sTrm.heading, def.subpages.terms.heading),
        paragraphs: asStrArr(sTrm.paragraphs, def.subpages.terms.paragraphs),
      },
      hse: {
        eyebrow: asStr(sHse.eyebrow, def.subpages.hse.eyebrow),
        title: asStr(sHse.title, def.subpages.hse.title),
        description: asStr(sHse.description, def.subpages.hse.description),
        heading: asStr(sHse.heading, def.subpages.hse.heading),
        bullets: asStrArr(sHse.bullets, def.subpages.hse.bullets),
        auditNote: asStr(sHse.auditNote, def.subpages.hse.auditNote),
      },
    },
    footer: {
      bio: asStr(ftr.bio, def.footer.bio),
      logoUrl: sanitizeSafeUrl(ftr.logoUrl, def.footer.logoUrl) || def.footer.logoUrl,
      copyrightText: asStr(ftr.copyrightText, def.footer.copyrightText),
      bottomRightText: asStr(ftr.bottomRightText, def.footer.bottomRightText),
      connectTitle: asStr(ftr.connectTitle, def.footer.connectTitle),
      columns: sanitizeFooterColumns(ftr.columns, def.footer.columns),
      socialLinks: sanitizeSocialLinks(ftr.socialLinks, def.footer.socialLinks),
    },
    meta: sanitizeCmsMeta(src.meta, def.meta!),
    customModules: sanitizeCustomModules(src.customModules),
    monetization: sanitizeMonetization(src.monetization, def.monetization!),
  };
}

export function formatActiveNetworkSummary(branches: Pick<Branch, 'city' | 'isActive'>[]): string {
  const active = branches.filter((b) => b.isActive);
  const pool = active.length > 0 ? active : branches;
  const uniqueCities = Array.from(new Set(pool.map((b) => b.city.trim()).filter(Boolean)));
  if (pool.length === 0) {
    return 'FTTH Optical Access Network';
  }
  return `FTTH Optical Access · ${pool.length} Regional ${pool.length === 1 ? 'Branch' : 'Branches'} Across ${uniqueCities.length} ${uniqueCities.length === 1 ? 'City' : 'Cities'}`;
}

export function getDefaultPackageMeta(
  category: 'domestic' | 'business',
  speedMbps: number
): { description: string; features: string[] } {
  if (category === 'business') {
    if (speedMbps >= 60) {
      return {
        description: 'High-capacity commercial optical link engineered for busy offices and heavy multi-user workloads.',
        features: ['Maximum Stability', 'Ultra-Low Ping', 'Priority NOC Support'],
      };
    }
    if (speedMbps >= 30) {
      return {
        description: 'Consistent business broadband built for cloud apps, VoIP calling, and growing teams.',
        features: ['Stable Throughput', 'Low Latency', 'Static IP Ready'],
      };
    }
    return {
      description: 'Dependable office fiber delivering stable speed and responsive uptime for daily operations.',
      features: ['Stable Speed', 'Low Ping', 'Priority Support'],
    };
  }
  if (speedMbps >= 15) {
    return {
      description: 'Fast family fiber tuned for 4K streaming, online gaming, video calls, and multiple devices.',
      features: ['Consistent Speed', 'Low Ping', 'Multi-Device Ready'],
    };
  }
  if (speedMbps >= 8) {
    return {
      description: 'Balanced home broadband for smooth HD streaming, remote work, and everyday gaming.',
      features: ['Stable Speed', 'Low Latency', 'HD Streaming Ready'],
    };
  }
  return {
    description: 'Reliable everyday fiber broadband for browsing, online classes, and steady home connectivity.',
    features: ['Stable Speed', 'Steady Ping', 'No Data Caps'],
  };
}

export function bumpSemver(
  version: string | undefined,
  level: 'patch' | 'minor' | 'major' = 'patch'
): string {
  const match = /^\s*v?(\d+)\.(\d+)\.(\d+)\s*$/.exec(version || '');
  let major = match ? Number(match[1]) : 1;
  let minor = match ? Number(match[2]) : 0;
  let patch = match ? Number(match[3]) : 0;
  if (level === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (level === 'minor') {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }
  return `${major}.${minor}.${patch}`;
}

export function sanitizeAdSenseClientId(raw: unknown, fallback = DEFAULT_ADSENSE_CLIENT_ID): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^ca-pub-\d{10,20}$/.test(trimmed)) return trimmed;
  if (/^pub-\d{10,20}$/.test(trimmed)) return `ca-${trimmed}`;
  if (/^\d{10,20}$/.test(trimmed)) return `ca-pub-${trimmed}`;
  return fallback;
}

export function sanitizeAdSlotId(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const digits = String(raw).replace(/\D+/g, '');
  if (/^\d{6,20}$/.test(digits)) return digits;
  return '';
}

export function sanitizeAdsTxt(raw: unknown, fallback = DEFAULT_ADS_TXT): string {
  if (typeof raw !== 'string') return fallback;
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.replace(/[\x00-\x1f\x7f]/g, '').trim())
    .filter((line) => line.length > 0 && line.length <= 240);
  if (lines.length === 0) return fallback;
  return lines.slice(0, 30).join('\n');
}

export function sanitizeCmsMeta(raw: unknown, fallback?: SiteCmsMeta): SiteCmsMeta {
  const base: SiteCmsMeta = fallback ?? {
    version: '1.0.0',
    lastReleaseNote: 'Initial CMS baseline configuration.',
    updatedAt: new Date(0).toISOString(),
    updatedBy: 'System Default',
  };
  if (!raw || typeof raw !== 'object') return { ...base };
  const obj = raw as Record<string, unknown>;
  const ver = typeof obj.version === 'string' && /^v?\d+\.\d+\.\d+$/.test(obj.version.trim())
    ? obj.version.trim().replace(/^v/, '')
    : base.version;
  return {
    version: ver,
    lastReleaseNote: asStr(obj.lastReleaseNote, base.lastReleaseNote).slice(0, 240),
    updatedAt: asStr(obj.updatedAt, base.updatedAt),
    updatedBy: asStr(obj.updatedBy, base.updatedBy).slice(0, 80),
  };
}

export function sanitizeMonetization(
  raw: unknown,
  fallback?: SiteCmsMonetization
): SiteCmsMonetization {
  const base: SiteCmsMonetization = fallback ?? {
    enabled: true,
    clientId: DEFAULT_ADSENSE_CLIENT_ID,
    autoAdsEnabled: true,
    showManualSlots: true,
    homeSlotId: '',
    packagesSlotId: '',
    subpageSlotId: '',
    adsTxtContent: DEFAULT_ADS_TXT,
  };
  if (!raw || typeof raw !== 'object') return { ...base };
  const obj = raw as Record<string, unknown>;
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : base.enabled,
    clientId: sanitizeAdSenseClientId(obj.clientId, base.clientId),
    autoAdsEnabled: typeof obj.autoAdsEnabled === 'boolean' ? obj.autoAdsEnabled : base.autoAdsEnabled,
    showManualSlots: typeof obj.showManualSlots === 'boolean' ? obj.showManualSlots : base.showManualSlots,
    homeSlotId: sanitizeAdSlotId(obj.homeSlotId),
    packagesSlotId: sanitizeAdSlotId(obj.packagesSlotId),
    subpageSlotId: sanitizeAdSlotId(obj.subpageSlotId),
    adsTxtContent: sanitizeAdsTxt(obj.adsTxtContent, base.adsTxtContent),
  };
}

const VALID_MODULE_LAYOUTS = new Set<SiteCmsModuleLayout>([
  'banner',
  'cards',
  'rich_text',
  'cta',
  'highlights',
]);
const VALID_MODULE_PLACEMENTS = new Set<SiteCmsModulePlacement>(['top', 'middle', 'bottom']);
const VALID_MODULE_THEMES = new Set<SiteCmsModuleTheme>(['light', 'dark', 'amber']);

export function sanitizeCustomModules(raw: unknown): SiteCmsCustomModule[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SiteCmsCustomModule[] = [];
  for (let i = 0; i < Math.min(raw.length, 40); i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const rawId = asStr(obj.id, `mod_${i + 1}`)
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 48);
    const id = rawId && !seen.has(rawId) ? rawId : `mod_${i + 1}_${seen.size}`;
    seen.add(id);

    const targetRaw = asStr(obj.targetPage, 'home');
    const targetPage: SiteCmsPageSlug | 'all_subpages' =
      targetRaw === 'all_subpages' || VALID_PAGE_SLUGS.has(targetRaw)
        ? (targetRaw as SiteCmsPageSlug | 'all_subpages')
        : 'home';

    const layoutRaw = asStr(obj.layout, 'banner') as SiteCmsModuleLayout;
    const placementRaw = asStr(obj.placement, 'bottom') as SiteCmsModulePlacement;
    const themeRaw = asStr(obj.theme, 'light') as SiteCmsModuleTheme;

    const rawItems = Array.isArray(obj.items) ? obj.items : [];
    const items: SiteCmsCustomModuleItem[] = rawItems
      .slice(0, 12)
      .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
      .map((it) => ({
        title: asStr(it.title, '').slice(0, 120),
        subtitle: asStr(it.subtitle, '').slice(0, 120),
        description: asStr(it.description, '').slice(0, 400),
      }));

    const verRaw = asStr(obj.moduleVersion, '1.0.0').trim().replace(/^v/, '');
    const moduleVersion = /^\d+\.\d+\.\d+$/.test(verRaw) ? verRaw : '1.0.0';

    out.push({
      id,
      name: asStr(obj.name, `Custom Module ${i + 1}`).slice(0, 80),
      targetPage,
      placement: VALID_MODULE_PLACEMENTS.has(placementRaw) ? placementRaw : 'bottom',
      layout: VALID_MODULE_LAYOUTS.has(layoutRaw) ? layoutRaw : 'banner',
      theme: VALID_MODULE_THEMES.has(themeRaw) ? themeRaw : 'light',
      eyebrow: asStr(obj.eyebrow, '').slice(0, 80),
      title: asStr(obj.title, '').slice(0, 140),
      description: asStr(obj.description, '').slice(0, 400),
      body: asStr(obj.body, '').slice(0, 3000),
      ctaLabel: asStr(obj.ctaLabel, '').slice(0, 60),
      ctaUrl: sanitizeSafeUrl(obj.ctaUrl, ''),
      items,
      order: Number.isFinite(Number(obj.order)) ? Number(obj.order) : i,
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
      moduleVersion,
      upgradeNotes: asStr(obj.upgradeNotes, '').slice(0, 300),
      updatedAt: asStr(obj.updatedAt, new Date(0).toISOString()),
    });
  }
  return out.sort((a, b) => a.order - b.order);
}

export function summarizeCmsDiff(prev: SiteCmsConfig, next: SiteCmsConfig): string[] {
  const changed: string[] = [];
  const check = (label: string, a: unknown, b: unknown) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      changed.push(label);
    }
  };
  check('Brand & Header', prev.header, next.header);
  check('Hero Section', prev.hero, next.hero);
  check('Home Sections', prev.homeSections, next.homeSections);
  check('Packages, DIA & NCR', [prev.subpages.packages, prev.subpages.register], [
    next.subpages.packages,
    next.subpages.register,
  ]);
  const prevOtherSub = { ...prev.subpages, packages: undefined, register: undefined };
  const nextOtherSub = { ...next.subpages, packages: undefined, register: undefined };
  check('Subpages', prevOtherSub, nextOtherSub);
  check('Footer & Social', prev.footer, next.footer);
  check('Custom Modules', prev.customModules ?? [], next.customModules ?? []);
  check('AdSense & Monetization', prev.monetization, next.monetization);
  return changed;
}
