import { isCompanyLogoImage } from "./jobHelpers.js";

// Use exact company names so similarly named employers keep their own branding.
const companies = [
  "1X Technologies",
  "ANYbotics",
  "Abridge",
  "Agility Robotics",
  "Analog",
  "Andromeda Surgical",
  "Anthropic",
  "Anyscale",
  "Applied Intuition",
  "Apptronik",
  "AssemblyAI",
  "Aurora",
  "Baseten",
  "Bedrock Robotics",
  "Braintrust",
  "Calder",
  "Carbon Robotics",
  "Cartesia",
  "Cognition",
  "Cohere",
  "Contoro Robotics",
  "CoreWeave",
  "Crusoe",
  "Databricks",
  "Decagon",
  "Deepgram",
  "Dexmate",
  "Dexterity",
  "Dyna Robotics",
  "Eka Robotics",
  "ElevenLabs",
  "Embo",
  "Exa",
  "Factory",
  "Figure AI",
  "General Robotics",
  "Generalist",
  "Glean",
  "Granola",
  "Graphcore",
  "Gravis Robotics",
  "Harvey",
  "HeyGen",
  "Infi Robotics",
  "Lambda",
  "LangChain",
  "Legora",
  "Locus Robotics",
  "Lovable",
  "Maven Robotics",
  "May Mobility",
  "Mecka AI",
  "Mercor",
  "Mistral AI",
  "Modal",
  "Motional",
  "Navflex",
  "Nebius",
  "Nuro",
  "OpenAI",
  "OpenArt AI",
  "OpenRouter",
  "Orchard Robotics",
  "Outrider",
  "Path Robotics",
  "Perplexity",
  "Physical Intelligence",
  "Pika",
  "Pinecone",
  "Prime Intellect",
  "Replit",
  "Rhoda AI",
  "RobCo",
  "SambaNova Systems",
  "Sarvam AI",
  "Scale AI",
  "Sereact",
  "Sierra",
  "Skild AI",
  "Skydio",
  "Snorkel AI",
  "Somm Robotics",
  "Standard Bots",
  "Sunday Robotics",
  "Suno",
  "Synthesia",
  "Tenstorrent",
  "Thinking Machines Lab",
  "Together AI",
  "Torc Robotics",
  "Tutor Intelligence",
  "Venti Technologies",
  "WRITER",
  "Waabi",
  "Waymo",
  "Wayve",
  "WorldEngine AI",
  "XDOF",
  "Zoox",
  "microagi"
];

const logos = new Map(companies.map(company => {
  const name = company.toLowerCase();
  const slug = name.replace(/[^a-z0-9]+/g, "-");
  return [name, "https://airoboticsjob.com/company-logos/" + slug + ".webp"];
}));

const aliases = new Map([
  ["figure", "figure ai"],
  ["sarvam", "sarvam ai"],
  ["sunday", "sunday robotics"],
]);

export function companyLogoUrl(company) {
  const name = company?.trim().toLowerCase();
  return logos.get(aliases.get(name) || name) || "";
}

export function cachedCompanyLogo(job) {
  // Older public listings may load before the network refresh completes.
  if (isCompanyLogoImage(job?.companyLogo)) return job.companyLogo;
  return companyLogoUrl(job?.company) || job?.companyLogo || "";
}
