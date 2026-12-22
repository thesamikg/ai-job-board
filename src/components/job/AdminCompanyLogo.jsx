import { isCompanyLogoImage } from "../../utils/jobHelpers";

export default function AdminCompanyLogo({ src }) {
  if (!isCompanyLogoImage(src)) return null;
  return (
    <img key={src} className="admin-company-logo" src={src} alt="" loading="lazy"
      width="24" height="24" referrerPolicy="no-referrer"
      onError={event => { event.currentTarget.hidden = true; }} />
  );
}
