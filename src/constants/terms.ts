/**
 * Terms & Conditions shown during onboarding. Bump TERMS_VERSION (constants/disabilities.ts)
 * whenever this text changes so a new signed consent is collected.
 * NOTE: template text — have it reviewed by a legal professional before public release.
 */
export const TERMS_SECTIONS: { title: string; body: string }[] = [
  {
    title: '1. What AccessOne AI is',
    body:
      'AccessOne AI is an assistive tool for persons with disabilities. It reads text aloud, describes surroundings, gives walking guidance, captions speech and translates to and from sign language. It is not a medical device and does not replace a white cane, guide dog, sign-language interpreter or caregiver.',
  },
  {
    title: '2. Limits of AI assistance',
    body:
      'Text reading, scene descriptions, obstacle warnings, captions and sign recognition are produced by AI and can be wrong or incomplete, especially in poor light, noise or with blurred images. Always confirm medicine names, doses and safety-critical information with a pharmacist, doctor or trusted person. Use walking guidance slowly and together with your usual mobility aids.',
  },
  {
    title: '3. Guardian / NGO primary account & sensitive personal data',
    body:
      'AccessOne AI accounts are created and managed by a Guardian or an NGO on behalf of the person with a disability so the user does not have to handle login barriers alone. Guardian/NGO details and the assisted person\'s disability type are stored securely and used only to personalise the app, keep the user safe and verify affiliations. They are never sold. You can view, correct or withdraw consent and request deletion at any time from Settings, as provided by the Digital Personal Data Protection Act, 2023.',
  },
  {
    title: '4. Camera and microphone',
    body:
      'Camera images and audio are processed only while a feature is active (for example reading text, captions, walking mode or sign bridge). Images and audio are sent securely to our servers and AI providers for recognition and are not kept after processing.',
  },
  {
    title: '5. Primary Guardian or NGO authorisation',
    body:
      'As the primary account holder (Parent, Spouse, Legal Guardian under the RPwD Act 2016 / National Trust Act 1999, or authorised NGO Coordinator), you confirm that the guardian/NGO and assisted person details provided are accurate and that you will support the user in using AccessOne safely. The assisted person\'s own wishes, privacy and dignity must be respected in every decision.',
  },
  {
    title: '6. NGO verification and office location',
    body:
      'When an NGO is the primary account holder or an affiliated organisation, the NGO details and the live location captured at the NGO office are used only to verify that affiliation. A verification status is set by AccessOne administrators, not by the app.',
  },
  {
    title: '7. Accessibility and your rights',
    body:
      'We design the app to meet WCAG 2.1 AA accessibility guidelines and the accessibility principles of the RPwD Act, 2016. If any part of the app is hard to use, tell us through Settings so we can fix it. Nothing in these terms limits your rights under Indian law.',
  },
  {
    title: '8. Electronic signature',
    body:
      'By signing on screen you agree to these terms. Your electronic signature, name, role (guardian, NGO representative, or assisted user), date and time are stored as a record of consent and have the same effect as a handwritten signature under the Information Technology Act, 2000.',
  },
];
