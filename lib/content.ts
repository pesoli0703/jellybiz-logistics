/**
 * Single source of truth for the marketing copy that is rendered on the
 * website AND fed to the AI assistant as its business knowledge.
 *
 * Edit the text here and both the page sections and the chatbot update together.
 * Contact details, address and links live in `lib/site.ts`.
 */

export const services = [
  { id: 'motorcycle', title: 'Motorcycle Dispatch', desc: 'Quick motorcycle deliveries for documents and small parcels within Lagos Island.' },
  { id: 'minivan', title: 'Mini Van Dispatch', desc: 'Larger or multiple items transported safely in our mini van service.' },
  { id: 'parcel', title: 'Parcel and Package Delivery', desc: 'Reliable parcel pickup and delivery for individuals and businesses.' },
  { id: 'loads', title: 'Small & Medium Loads', desc: 'Transport solutions for small to medium-sized goods within confirmed areas.' },
  { id: 'local', title: 'Local Delivery Support', desc: 'Assistance for local pickup and delivery arrangements.' },
  { id: 'business', title: 'Business Delivery Support', desc: 'Regular dispatch support for online sellers, shops and offices.' }
]

export const trustPoints = [
  'Fast Delivery',
  'Safe & Reliable',
  'City & Within Town',
  'Small & Medium Loads',
  'Parcels & Packages',
  '24/7 Support'
]

export const howItWorksSteps = [
  'Tell us what you need delivered',
  'Share the pickup and destination details',
  'Contact Jellybiz to confirm availability and pricing',
  'Arrange the pickup and delivery'
]

export const whyJellyItems = [
  'Delivery options for different package sizes',
  'Affordable, transparent pricing when confirmed',
  'A convenient WhatsApp booking process',
  'Support for individuals and business customers',
  'Local Lagos Island business address',
  'Direct communication about delivery arrangements'
]

export const faqs = [
  { q: 'What delivery services does Jellybiz offer?', a: 'Motorcycle dispatch, mini van dispatch, parcel delivery, and small/medium load transport within our confirmed service areas.' },
  { q: 'How do I request a dispatch rider?', a: 'Use the "Book a Delivery" WhatsApp button or fill the delivery enquiry form which opens WhatsApp with your details.' },
  { q: 'How can I get a delivery quote?', a: 'Contact Jellybiz on WhatsApp with pickup and destination details for an availability and pricing confirmation.' },
  { q: 'Does Jellybiz deliver larger packages?', a: 'We offer mini van and small/medium load services for larger items where the size and route are suitable. Please confirm by contacting us.' },
  { q: 'Can online vendors arrange recurring deliveries?', a: 'Yes. Discuss business delivery arrangements via the business contact button to plan recurring pickups and rates.' },
  { q: 'Which areas does Jellybiz cover?', a: 'Jellybiz is based in Lagos Island. Please contact us to check availability for your specific pickup and delivery locations.' },
  { q: 'How can I contact Jellybiz?', a: 'Phone/WhatsApp: 0708 424 3119. Email: jelili_abubakar@yahoo.com. Instagram: @jellybiz.logistics' },
  { q: 'How do I confirm whether a delivery request has been accepted?', a: 'After opening WhatsApp and sending your enquiry, Jellybiz will confirm availability and pricing in the chat. The website only opens the chat — confirmation happens during direct communication.' }
]
