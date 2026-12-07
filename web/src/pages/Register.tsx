import { FOCKIS_API_URL } from "../config/fockisConfig";

import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Ban,
  BellOff,
  BookOpen,
  Briefcase,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleCheck,
  Eye,
  EyeOff,
  FileText,
  Flag,
  Globe,
  GraduationCap,
  Info,
  Lock,
  Mail,
  MessageCircle,
  ShieldCheck,
  ShoppingBag,
  User,
  UserCheck,
  UserPlus,
  Users,
  Video,
} from "lucide-react";

import { withReturnTo } from "../utils/returnTo";
import { useFockisTranslation } from "../i18n/useFockisTranslation";
import LanguageSelector from "../i18n/components/LanguageSelector";
import { ageText, type AgeText } from "../features/age-assurance/ageI18n";
import { familyText } from "../features/family/familyI18n";
import { TEEN_PROTECTIONS, checkAge, rulesFor } from "../features/age-assurance/ageRules";
import PolicyReviewModal from "../features/user-policy/components/PolicyReviewModal";
import { policyCenterApi, type PublicPolicy } from "../features/user-policy/api/policyCenterApi";
import "../features/age-assurance/RegisterWizard.scss";

// ============================================================================
// API CONFIGURATION
// ============================================================================

const API_BASE_URL = (

  import.meta.env.VITE_API_URL ||

  import.meta.env.VITE_API_BASE_URL ||

  FOCKIS_API_URL

).replace(/\/+$/, "");



// ============================================================================

// COUNTRY DATA

// ============================================================================



interface Country {

  code: string;

  name: string;

  callingCode: string;

  flag: string;

}



// Complete country list with ISO alpha-2 codes and international calling codes.

const COUNTRIES: Country[] = [

  // --------------------------------------------------------------------------

  // A

  // --------------------------------------------------------------------------

  {

    code: "AF",

    name: "Afghanistan",

    callingCode: "+93",

    flag: "🇦🇫",

  },

  {

    code: "AL",

    name: "Albania",

    callingCode: "+355",

    flag: "🇦🇱",

  },

  {

    code: "DZ",

    name: "Algeria",

    callingCode: "+213",

    flag: "🇩🇿",

  },

  {

    code: "AD",

    name: "Andorra",

    callingCode: "+376",

    flag: "🇦🇩",

  },

  {

    code: "AO",

    name: "Angola",

    callingCode: "+244",

    flag: "🇦🇴",

  },

  {

    code: "AG",

    name: "Antigua and Barbuda",

    callingCode: "+1",

    flag: "🇦🇬",

  },

  {

    code: "AR",

    name: "Argentina",

    callingCode: "+54",

    flag: "🇦🇷",

  },

  {

    code: "AM",

    name: "Armenia",

    callingCode: "+374",

    flag: "🇦🇲",

  },

  {

    code: "AU",

    name: "Australia",

    callingCode: "+61",

    flag: "🇦🇺",

  },

  {

    code: "AT",

    name: "Austria",

    callingCode: "+43",

    flag: "🇦🇹",

  },

  {

    code: "AZ",

    name: "Azerbaijan",

    callingCode: "+994",

    flag: "🇦🇿",

  },



  // --------------------------------------------------------------------------

  // B

  // --------------------------------------------------------------------------

  {

    code: "BS",

    name: "Bahamas",

    callingCode: "+1",

    flag: "🇧🇸",

  },

  {

    code: "BH",

    name: "Bahrain",

    callingCode: "+973",

    flag: "🇧🇭",

  },

  {

    code: "BD",

    name: "Bangladesh",

    callingCode: "+880",

    flag: "🇧🇩",

  },

  {

    code: "BB",

    name: "Barbados",

    callingCode: "+1",

    flag: "🇧🇧",

  },

  {

    code: "BY",

    name: "Belarus",

    callingCode: "+375",

    flag: "🇧🇾",

  },

  {

    code: "BE",

    name: "Belgium",

    callingCode: "+32",

    flag: "🇧🇪",

  },

  {

    code: "BZ",

    name: "Belize",

    callingCode: "+501",

    flag: "🇧🇿",

  },

  {

    code: "BJ",

    name: "Benin",

    callingCode: "+229",

    flag: "🇧🇯",

  },

  {

    code: "BT",

    name: "Bhutan",

    callingCode: "+975",

    flag: "🇧🇹",

  },

  {

    code: "BO",

    name: "Bolivia",

    callingCode: "+591",

    flag: "🇧🇴",

  },

  {

    code: "BA",

    name: "Bosnia and Herzegovina",

    callingCode: "+387",

    flag: "🇧🇦",

  },

  {

    code: "BW",

    name: "Botswana",

    callingCode: "+267",

    flag: "🇧🇼",

  },

  {

    code: "BR",

    name: "Brazil",

    callingCode: "+55",

    flag: "🇧🇷",

  },

  {

    code: "BN",

    name: "Brunei",

    callingCode: "+673",

    flag: "🇧🇳",

  },

  {

    code: "BG",

    name: "Bulgaria",

    callingCode: "+359",

    flag: "🇧🇬",

  },

  {

    code: "BF",

    name: "Burkina Faso",

    callingCode: "+226",

    flag: "🇧🇫",

  },

  {

    code: "BI",

    name: "Burundi",

    callingCode: "+257",

    flag: "🇧🇮",

  },



  // --------------------------------------------------------------------------

  // C

  // --------------------------------------------------------------------------

  {

    code: "CV",

    name: "Cabo Verde",

    callingCode: "+238",

    flag: "🇨🇻",

  },

  {

    code: "KH",

    name: "Cambodia",

    callingCode: "+855",

    flag: "🇰🇭",

  },

  {

    code: "CM",

    name: "Cameroon",

    callingCode: "+237",

    flag: "🇨🇲",

  },

  {

    code: "CA",

    name: "Canada",

    callingCode: "+1",

    flag: "🇨🇦",

  },

  {

    code: "CF",

    name: "Central African Republic",

    callingCode: "+236",

    flag: "🇨🇫",

  },

  {

    code: "TD",

    name: "Chad",

    callingCode: "+235",

    flag: "🇹🇩",

  },

  {

    code: "CL",

    name: "Chile",

    callingCode: "+56",

    flag: "🇨🇱",

  },

  {

    code: "CN",

    name: "China",

    callingCode: "+86",

    flag: "🇨🇳",

  },

  {

    code: "CO",

    name: "Colombia",

    callingCode: "+57",

    flag: "🇨🇴",

  },

  {

    code: "KM",

    name: "Comoros",

    callingCode: "+269",

    flag: "🇰🇲",

  },

  {

    code: "CG",

    name: "Republic of the Congo",

    callingCode: "+242",

    flag: "🇨🇬",

  },

  {

    code: "CD",

    name: "Democratic Republic of the Congo",

    callingCode: "+243",

    flag: "🇨🇩",

  },

  {

    code: "CR",

    name: "Costa Rica",

    callingCode: "+506",

    flag: "🇨🇷",

  },

  {

    code: "CI",

    name: "Côte d'Ivoire",

    callingCode: "+225",

    flag: "🇨🇮",

  },

  {

    code: "HR",

    name: "Croatia",

    callingCode: "+385",

    flag: "🇭🇷",

  },

  {

    code: "CU",

    name: "Cuba",

    callingCode: "+53",

    flag: "🇨🇺",

  },

  {

    code: "CY",

    name: "Cyprus",

    callingCode: "+357",

    flag: "🇨🇾",

  },

  {

    code: "CZ",

    name: "Czechia",

    callingCode: "+420",

    flag: "🇨🇿",

  },



  // --------------------------------------------------------------------------

  // D

  // --------------------------------------------------------------------------

  {

    code: "DK",

    name: "Denmark",

    callingCode: "+45",

    flag: "🇩🇰",

  },

  {

    code: "DJ",

    name: "Djibouti",

    callingCode: "+253",

    flag: "🇩🇯",

  },

  {

    code: "DM",

    name: "Dominica",

    callingCode: "+1",

    flag: "🇩🇲",

  },

  {

    code: "DO",

    name: "Dominican Republic",

    callingCode: "+1",

    flag: "🇩🇴",

  },



  // --------------------------------------------------------------------------

  // E

  // --------------------------------------------------------------------------

  {

    code: "EC",

    name: "Ecuador",

    callingCode: "+593",

    flag: "🇪🇨",

  },

  {

    code: "EG",

    name: "Egypt",

    callingCode: "+20",

    flag: "🇪🇬",

  },

  {

    code: "SV",

    name: "El Salvador",

    callingCode: "+503",

    flag: "🇸🇻",

  },

  {

    code: "GQ",

    name: "Equatorial Guinea",

    callingCode: "+240",

    flag: "🇬🇶",

  },

  {

    code: "ER",

    name: "Eritrea",

    callingCode: "+291",

    flag: "🇪🇷",

  },

  {

    code: "EE",

    name: "Estonia",

    callingCode: "+372",

    flag: "🇪🇪",

  },

  {

    code: "SZ",

    name: "Eswatini",

    callingCode: "+268",

    flag: "🇸🇿",

  },

  {

    code: "ET",

    name: "Ethiopia",

    callingCode: "+251",

    flag: "🇪🇹",

  },



  // --------------------------------------------------------------------------

  // F

  // --------------------------------------------------------------------------

  {

    code: "FJ",

    name: "Fiji",

    callingCode: "+679",

    flag: "🇫🇯",

  },

  {

    code: "FI",

    name: "Finland",

    callingCode: "+358",

    flag: "🇫🇮",

  },

  {

    code: "FR",

    name: "France",

    callingCode: "+33",

    flag: "🇫🇷",

  },



  // --------------------------------------------------------------------------

  // G

  // --------------------------------------------------------------------------

  {

    code: "GA",

    name: "Gabon",

    callingCode: "+241",

    flag: "🇬🇦",

  },

  {

    code: "GM",

    name: "Gambia",

    callingCode: "+220",

    flag: "🇬🇲",

  },

  {

    code: "GE",

    name: "Georgia",

    callingCode: "+995",

    flag: "🇬🇪",

  },

  {

    code: "DE",

    name: "Germany",

    callingCode: "+49",

    flag: "🇩🇪",

  },

  {

    code: "GH",

    name: "Ghana",

    callingCode: "+233",

    flag: "🇬🇭",

  },

  {

    code: "GR",

    name: "Greece",

    callingCode: "+30",

    flag: "🇬🇷",

  },

  {

    code: "GD",

    name: "Grenada",

    callingCode: "+1",

    flag: "🇬🇩",

  },

  {

    code: "GT",

    name: "Guatemala",

    callingCode: "+502",

    flag: "🇬🇹",

  },

  {

    code: "GN",

    name: "Guinea",

    callingCode: "+224",

    flag: "🇬🇳",

  },

  {

    code: "GW",

    name: "Guinea-Bissau",

    callingCode: "+245",

    flag: "🇬🇼",

  },

  {

    code: "GY",

    name: "Guyana",

    callingCode: "+592",

    flag: "🇬🇾",

  },



  // --------------------------------------------------------------------------

  // H

  // --------------------------------------------------------------------------

  {

    code: "HT",

    name: "Haiti",

    callingCode: "+509",

    flag: "🇭🇹",

  },

  {

    code: "HN",

    name: "Honduras",

    callingCode: "+504",

    flag: "🇭🇳",

  },

  {

    code: "HU",

    name: "Hungary",

    callingCode: "+36",

    flag: "🇭🇺",

  },



  // --------------------------------------------------------------------------

  // I

  // --------------------------------------------------------------------------

  {

    code: "IS",

    name: "Iceland",

    callingCode: "+354",

    flag: "🇮🇸",

  },

  {

    code: "IN",

    name: "India",

    callingCode: "+91",

    flag: "🇮🇳",

  },

  {

    code: "ID",

    name: "Indonesia",

    callingCode: "+62",

    flag: "🇮🇩",

  },

  {

    code: "IR",

    name: "Iran",

    callingCode: "+98",

    flag: "🇮🇷",

  },

  {

    code: "IQ",

    name: "Iraq",

    callingCode: "+964",

    flag: "🇮🇶",

  },

  {

    code: "IE",

    name: "Ireland",

    callingCode: "+353",

    flag: "🇮🇪",

  },

  {

    code: "IL",

    name: "Israel",

    callingCode: "+972",

    flag: "🇮🇱",

  },

  {

    code: "IT",

    name: "Italy",

    callingCode: "+39",

    flag: "🇮🇹",

  },



  // --------------------------------------------------------------------------

  // J

  // --------------------------------------------------------------------------

  {

    code: "JM",

    name: "Jamaica",

    callingCode: "+1",

    flag: "🇯🇲",

  },

  {

    code: "JP",

    name: "Japan",

    callingCode: "+81",

    flag: "🇯🇵",

  },

  {

    code: "JO",

    name: "Jordan",

    callingCode: "+962",

    flag: "🇯🇴",

  },



  // --------------------------------------------------------------------------

  // K

  // --------------------------------------------------------------------------

  {

    code: "KZ",

    name: "Kazakhstan",

    callingCode: "+7",

    flag: "🇰🇿",

  },

  {

    code: "KE",

    name: "Kenya",

    callingCode: "+254",

    flag: "🇰🇪",

  },

  {

    code: "KI",

    name: "Kiribati",

    callingCode: "+686",

    flag: "🇰🇮",

  },

  {

    code: "KP",

    name: "North Korea",

    callingCode: "+850",

    flag: "🇰🇵",

  },

  {

    code: "KR",

    name: "South Korea",

    callingCode: "+82",

    flag: "🇰🇷",

  },

  {

    code: "KW",

    name: "Kuwait",

    callingCode: "+965",

    flag: "🇰🇼",

  },

  {

    code: "KG",

    name: "Kyrgyzstan",

    callingCode: "+996",

    flag: "🇰🇬",

  },



  // --------------------------------------------------------------------------

  // L

  // --------------------------------------------------------------------------

  {

    code: "LA",

    name: "Laos",

    callingCode: "+856",

    flag: "🇱🇦",

  },

  {

    code: "LV",

    name: "Latvia",

    callingCode: "+371",

    flag: "🇱🇻",

  },

  {

    code: "LB",

    name: "Lebanon",

    callingCode: "+961",

    flag: "🇱🇧",

  },

  {

    code: "LS",

    name: "Lesotho",

    callingCode: "+266",

    flag: "🇱🇸",

  },

  {

    code: "LR",

    name: "Liberia",

    callingCode: "+231",

    flag: "🇱🇷",

  },

  {

    code: "LY",

    name: "Libya",

    callingCode: "+218",

    flag: "🇱🇾",

  },

  {

    code: "LI",

    name: "Liechtenstein",

    callingCode: "+423",

    flag: "🇱🇮",

  },

  {

    code: "LT",

    name: "Lithuania",

    callingCode: "+370",

    flag: "🇱🇹",

  },

  {

    code: "LU",

    name: "Luxembourg",

    callingCode: "+352",

    flag: "🇱🇺",

  },



  // --------------------------------------------------------------------------

  // M

  // --------------------------------------------------------------------------

  {

    code: "MG",

    name: "Madagascar",

    callingCode: "+261",

    flag: "🇲🇬",

  },

  {

    code: "MW",

    name: "Malawi",

    callingCode: "+265",

    flag: "🇲🇼",

  },

  {

    code: "MY",

    name: "Malaysia",

    callingCode: "+60",

    flag: "🇲🇾",

  },

  {

    code: "MV",

    name: "Maldives",

    callingCode: "+960",

    flag: "🇲🇻",

  },

  {

    code: "ML",

    name: "Mali",

    callingCode: "+223",

    flag: "🇲🇱",

  },

  {

    code: "MT",

    name: "Malta",

    callingCode: "+356",

    flag: "🇲🇹",

  },

  {

    code: "MH",

    name: "Marshall Islands",

    callingCode: "+692",

    flag: "🇲🇭",

  },

  {

    code: "MR",

    name: "Mauritania",

    callingCode: "+222",

    flag: "🇲🇷",

  },

  {

    code: "MU",

    name: "Mauritius",

    callingCode: "+230",

    flag: "🇲🇺",

  },

  {

    code: "MX",

    name: "Mexico",

    callingCode: "+52",

    flag: "🇲🇽",

  },

  {

    code: "FM",

    name: "Micronesia",

    callingCode: "+691",

    flag: "🇫🇲",

  },

  {

    code: "MD",

    name: "Moldova",

    callingCode: "+373",

    flag: "🇲🇩",

  },

  {

    code: "MC",

    name: "Monaco",

    callingCode: "+377",

    flag: "🇲🇨",

  },

  {

    code: "MN",

    name: "Mongolia",

    callingCode: "+976",

    flag: "🇲🇳",

  },

  {

    code: "ME",

    name: "Montenegro",

    callingCode: "+382",

    flag: "🇲🇪",

  },

  {

    code: "MA",

    name: "Morocco",

    callingCode: "+212",

    flag: "🇲🇦",

  },

  {

    code: "MZ",

    name: "Mozambique",

    callingCode: "+258",

    flag: "🇲🇿",

  },

  {

    code: "MM",

    name: "Myanmar",

    callingCode: "+95",

    flag: "🇲🇲",

  },



  // --------------------------------------------------------------------------

  // N

  // --------------------------------------------------------------------------

  {

    code: "NA",

    name: "Namibia",

    callingCode: "+264",

    flag: "🇳🇦",

  },

  {

    code: "NR",

    name: "Nauru",

    callingCode: "+674",

    flag: "🇳🇷",

  },

  {

    code: "NP",

    name: "Nepal",

    callingCode: "+977",

    flag: "🇳🇵",

  },

  {

    code: "NL",

    name: "Netherlands",

    callingCode: "+31",

    flag: "🇳🇱",

  },

  {

    code: "NZ",

    name: "New Zealand",

    callingCode: "+64",

    flag: "🇳🇿",

  },

  {

    code: "NI",

    name: "Nicaragua",

    callingCode: "+505",

    flag: "🇳🇮",

  },

  {

    code: "NE",

    name: "Niger",

    callingCode: "+227",

    flag: "🇳🇪",

  },

  {

    code: "NG",

    name: "Nigeria",

    callingCode: "+234",

    flag: "🇳🇬",

  },

  {

    code: "MK",

    name: "North Macedonia",

    callingCode: "+389",

    flag: "🇲🇰",

  },

  {

    code: "NO",

    name: "Norway",

    callingCode: "+47",

    flag: "🇳🇴",

  },



  // --------------------------------------------------------------------------

  // O

  // --------------------------------------------------------------------------

  {

    code: "OM",

    name: "Oman",

    callingCode: "+968",

    flag: "🇴🇲",

  },



  // --------------------------------------------------------------------------

  // P

  // --------------------------------------------------------------------------

  {

    code: "PK",

    name: "Pakistan",

    callingCode: "+92",

    flag: "🇵🇰",

  },

  {

    code: "PW",

    name: "Palau",

    callingCode: "+680",

    flag: "🇵🇼",

  },

  {

    code: "PS",

    name: "Palestine",

    callingCode: "+970",

    flag: "🇵🇸",

  },

  {

    code: "PA",

    name: "Panama",

    callingCode: "+507",

    flag: "🇵🇦",

  },

  {

    code: "PG",

    name: "Papua New Guinea",

    callingCode: "+675",

    flag: "🇵🇬",

  },

  {

    code: "PY",

    name: "Paraguay",

    callingCode: "+595",

    flag: "🇵🇾",

  },

  {

    code: "PE",

    name: "Peru",

    callingCode: "+51",

    flag: "🇵🇪",

  },

  {

    code: "PH",

    name: "Philippines",

    callingCode: "+63",

    flag: "🇵🇭",

  },

  {

    code: "PL",

    name: "Poland",

    callingCode: "+48",

    flag: "🇵🇱",

  },

  {

    code: "PT",

    name: "Portugal",

    callingCode: "+351",

    flag: "🇵🇹",

  },

  {

    code: "PR",

    name: "Puerto Rico",

    callingCode: "+1",

    flag: "🇵🇷",

  },



  // --------------------------------------------------------------------------

  // Q

  // --------------------------------------------------------------------------

  {

    code: "QA",

    name: "Qatar",

    callingCode: "+974",

    flag: "🇶🇦",

  },



  // --------------------------------------------------------------------------

  // R

  // --------------------------------------------------------------------------

  {

    code: "RO",

    name: "Romania",

    callingCode: "+40",

    flag: "🇷🇴",

  },

  {

    code: "RU",

    name: "Russia",

    callingCode: "+7",

    flag: "🇷🇺",

  },

  {

    code: "RW",

    name: "Rwanda",

    callingCode: "+250",

    flag: "🇷🇼",

  },



  // --------------------------------------------------------------------------

  // S

  // --------------------------------------------------------------------------

  {

    code: "KN",

    name: "Saint Kitts and Nevis",

    callingCode: "+1",

    flag: "🇰🇳",

  },

  {

    code: "LC",

    name: "Saint Lucia",

    callingCode: "+1",

    flag: "🇱🇨",

  },

  {

    code: "VC",

    name: "Saint Vincent and the Grenadines",

    callingCode: "+1",

    flag: "🇻🇨",

  },

  {

    code: "WS",

    name: "Samoa",

    callingCode: "+685",

    flag: "🇼🇸",

  },

  {

    code: "SM",

    name: "San Marino",

    callingCode: "+378",

    flag: "🇸🇲",

  },

  {

    code: "ST",

    name: "São Tomé and Príncipe",

    callingCode: "+239",

    flag: "🇸🇹",

  },

  {

    code: "SA",

    name: "Saudi Arabia",

    callingCode: "+966",

    flag: "🇸🇦",

  },

  {

    code: "SN",

    name: "Senegal",

    callingCode: "+221",

    flag: "🇸🇳",

  },

  {

    code: "RS",

    name: "Serbia",

    callingCode: "+381",

    flag: "🇷🇸",

  },

  {

    code: "SC",

    name: "Seychelles",

    callingCode: "+248",

    flag: "🇸🇨",

  },

  {

    code: "SL",

    name: "Sierra Leone",

    callingCode: "+232",

    flag: "🇸🇱",

  },

  {

    code: "SG",

    name: "Singapore",

    callingCode: "+65",

    flag: "🇸🇬",

  },

  {

    code: "SK",

    name: "Slovakia",

    callingCode: "+421",

    flag: "🇸🇰",

  },

  {

    code: "SI",

    name: "Slovenia",

    callingCode: "+386",

    flag: "🇸🇮",

  },

  {

    code: "SB",

    name: "Solomon Islands",

    callingCode: "+677",

    flag: "🇸🇧",

  },

  {

    code: "SO",

    name: "Somalia",

    callingCode: "+252",

    flag: "🇸🇴",

  },

  {

    code: "ZA",

    name: "South Africa",

    callingCode: "+27",

    flag: "🇿🇦",

  },

  {

    code: "SS",

    name: "South Sudan",

    callingCode: "+211",

    flag: "🇸🇸",

  },

  {

    code: "ES",

    name: "Spain",

    callingCode: "+34",

    flag: "🇪🇸",

  },

  {

    code: "LK",

    name: "Sri Lanka",

    callingCode: "+94",

    flag: "🇱🇰",

  },

  {

    code: "SD",

    name: "Sudan",

    callingCode: "+249",

    flag: "🇸🇩",

  },

  {

    code: "SR",

    name: "Suriname",

    callingCode: "+597",

    flag: "🇸🇷",

  },

  {

    code: "SE",

    name: "Sweden",

    callingCode: "+46",

    flag: "🇸🇪",

  },

  {

    code: "CH",

    name: "Switzerland",

    callingCode: "+41",

    flag: "🇨🇭",

  },

  {

    code: "SY",

    name: "Syria",

    callingCode: "+963",

    flag: "🇸🇾",

  },



  // --------------------------------------------------------------------------

  // T

  // --------------------------------------------------------------------------

  {

    code: "TW",

    name: "Taiwan",

    callingCode: "+886",

    flag: "🇹🇼",

  },

  {

    code: "TJ",

    name: "Tajikistan",

    callingCode: "+992",

    flag: "🇹🇯",

  },

  {

    code: "TZ",

    name: "Tanzania",

    callingCode: "+255",

    flag: "🇹🇿",

  },

  {

    code: "TH",

    name: "Thailand",

    callingCode: "+66",

    flag: "🇹🇭",

  },

  {

    code: "TL",

    name: "Timor-Leste",

    callingCode: "+670",

    flag: "🇹🇱",

  },

  {

    code: "TG",

    name: "Togo",

    callingCode: "+228",

    flag: "🇹🇬",

  },

  {

    code: "TO",

    name: "Tonga",

    callingCode: "+676",

    flag: "🇹🇴",

  },

  {

    code: "TT",

    name: "Trinidad and Tobago",

    callingCode: "+1",

    flag: "🇹🇹",

  },

  {

    code: "TN",

    name: "Tunisia",

    callingCode: "+216",

    flag: "🇹🇳",

  },

  {

    code: "TR",

    name: "Türkiye",

    callingCode: "+90",

    flag: "🇹🇷",

  },

  {

    code: "TM",

    name: "Turkmenistan",

    callingCode: "+993",

    flag: "🇹🇲",

  },

  {

    code: "TV",

    name: "Tuvalu",

    callingCode: "+688",

    flag: "🇹🇻",

  },



  // --------------------------------------------------------------------------

  // U

  // --------------------------------------------------------------------------

  {

    code: "UG",

    name: "Uganda",

    callingCode: "+256",

    flag: "🇺🇬",

  },

  {

    code: "UA",

    name: "Ukraine",

    callingCode: "+380",

    flag: "🇺🇦",

  },

  {

    code: "AE",

    name: "United Arab Emirates",

    callingCode: "+971",

    flag: "🇦🇪",

  },

  {

    code: "GB",

    name: "United Kingdom",

    callingCode: "+44",

    flag: "🇬🇧",

  },

  {

    code: "US",

    name: "United States",

    callingCode: "+1",

    flag: "🇺🇸",

  },

  {

    code: "UY",

    name: "Uruguay",

    callingCode: "+598",

    flag: "🇺🇾",

  },

  {

    code: "UZ",

    name: "Uzbekistan",

    callingCode: "+998",

    flag: "🇺🇿",

  },



  // --------------------------------------------------------------------------

  // V

  // --------------------------------------------------------------------------

  {

    code: "VU",

    name: "Vanuatu",

    callingCode: "+678",

    flag: "🇻🇺",

  },

  {

    code: "VA",

    name: "Vatican City",

    callingCode: "+39",

    flag: "🇻🇦",

  },

  {

    code: "VE",

    name: "Venezuela",

    callingCode: "+58",

    flag: "🇻🇪",

  },

  {

    code: "VN",

    name: "Vietnam",

    callingCode: "+84",

    flag: "🇻🇳",

  },



  // --------------------------------------------------------------------------

  // Y

  // --------------------------------------------------------------------------

  {

    code: "YE",

    name: "Yemen",

    callingCode: "+967",

    flag: "🇾🇪",

  },



  // --------------------------------------------------------------------------

  // Z

  // --------------------------------------------------------------------------

  {

    code: "ZM",

    name: "Zambia",

    callingCode: "+260",

    flag: "🇿🇲",

  },

  {

    code: "ZW",

    name: "Zimbabwe",

    callingCode: "+263",

    flag: "🇿🇼",

  },

];

// ============================================================================
// REGISTER (three steps: account → age & safety → policies & finish)
// ============================================================================

type Step = 1 | 2 | 3;
type FieldErrors = Partial<Record<"firstName" | "lastName" | "username" | "email" | "countryCode" | "password" | "confirmPassword", string>>;

/** Kept for this browser session once someone under the minimum age continues. */
const AGE_BLOCK_KEY = "fockis_signup_age_block";

/** Public Family & Child Safety page (opens in a new tab so the form is kept). */
const FAMILY_PATH = "/family?from=register";

const REQUIRED_POLICY_SLUGS = [
  "terms",
  "privacy",
  "community-guidelines",
  "child-safety",
  "payments",
  "shop-advertising",
  "copyright",
];

function readAgeBlock() {
  try {
    return window.sessionStorage.getItem(AGE_BLOCK_KEY) === "1";
  } catch {
    return false;
  }
}

function writeAgeBlock() {
  try {
    window.sessionStorage.setItem(AGE_BLOCK_KEY, "1");
  } catch {
    /* storage unavailable: the server still refuses the sign-up */
  }
}

/** Same rule as the server: no name, username or email (3+ letters) inside the password. */
function usesPersonalInfo(password: string, parts: string[]) {
  const p = password.toLowerCase();
  return parts
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 3)
    .some((s) => p.includes(s));
}

function passwordStrength(password: string, rulesMet: number): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  if (rulesMet === 3) return password.length >= 16 ? 4 : 3;
  return rulesMet === 2 ? 2 : 1;
}

function utcToday() {
  return new Date().toISOString().slice(0, 10);
}

function utcYearsAgo(years: number) {
  return `${new Date().getUTCFullYear() - years}-01-01`;
}

export default function Register() {
  const navigate = useNavigate();
  const { language, t: tGlobal } = useFockisTranslation();
  const t = useMemo(() => ageText(language), [language]);

  const [step, setStep] = useState<Step>(1);

  // Step 1 — kept in memory only (never written to storage).
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showErrors1, setShowErrors1] = useState(false);

  // Step 2
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [showErrors2, setShowErrors2] = useState(false);
  const [ageBlocked, setAgeBlocked] = useState(readAgeBlock);

  // Step 3
  const [policies, setPolicies] = useState<PublicPolicy[]>([]);
  const [policiesLoading, setPoliciesLoading] = useState(true);
  const [policiesError, setPoliciesError] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [acceptedVersions, setAcceptedVersions] = useState<string[] | null>(null);
  const [agree, setAgree] = useState(false);
  const [marketing, setMarketing] = useState(false);

  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState("");

  // Finishing a sign-up started with Apple / Google / Microsoft (signed ticket from the server).
  const ft = useMemo(() => familyText(language), [language]);
  const socialTicket = useMemo(() => new URLSearchParams(window.location.search).get("social_ticket") ?? "", []);
  const [social, setSocial] = useState<{ provider: string; email: string } | null>(null);
  useEffect(() => {
    if (!socialTicket) return;
    axios
      .post(`${API_BASE_URL}/auth/social/ticket`, { ticket: socialTicket }, { timeout: 15000 })
      .then((r) => {
        const d = r.data as { provider: string; email: string; firstName: string; lastName: string };
        setSocial({ provider: d.provider, email: d.email });
        setEmail(d.email);
        if (d.firstName) setFirstName((v) => v || d.firstName);
        if (d.lastName) setLastName((v) => v || d.lastName);
      })
      .catch(() => setFormError(ft("so_err_expired")));
  }, [socialTicket, ft]);

  const sortedCountries = useMemo(() => [...COUNTRIES].sort((a, b) => a.name.localeCompare(b.name)), []);
  const selectedCountry = useMemo<Country | null>(() => COUNTRIES.find((c) => c.code === countryCode) ?? null, [countryCode]);

  const rules = rulesFor(countryCode);
  const age = useMemo(() => checkAge(dateOfBirth, countryCode), [dateOfBirth, countryCode]);
  const ageGroup = age.valid ? age.ageGroup : null;
  const isTeen = ageGroup === "teen";

  // Policies come from the Policy & Compliance system (published, required).
  const loadPolicies = useCallback(async () => {
    setPoliciesLoading(true);
    setPoliciesError("");
    try {
      const items = await policyCenterApi.publicPolicies();
      setPolicies(items.filter((p) => p.requiredAcceptance));
    } catch {
      setPoliciesError(t("policiesLoadError"));
    } finally {
      setPoliciesLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadPolicies();
  }, [loadPolicies]);

  // A teen can't opt in to promotional email.
  useEffect(() => {
    if (isTeen) setMarketing(false);
  }, [isTeen]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step]);

  // ---------------------------------------------------------------- step 1
  const pwRules = {
    length: password.length >= 12,
    mix: /[A-Z]/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password),
    personal: Boolean(password) && !usesPersonalInfo(password, [firstName, lastName, username, email.split("@")[0] ?? ""]),
  };
  const pwRulesMet = Object.values(pwRules).filter(Boolean).length;

  const errors1: FieldErrors = {};
  if (!firstName.trim()) errors1.firstName = t("fieldRequired");
  if (!lastName.trim()) errors1.lastName = t("fieldRequired");
  if (!username.trim()) errors1.username = t("fieldRequired");
  else if (!/^[a-z0-9._]{3,30}$/i.test(username.trim())) errors1.username = t("usernameInvalid");
  if (!email.trim()) errors1.email = t("fieldRequired");
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors1.email = t("emailInvalid");
  if (!countryCode) errors1.countryCode = t("fieldRequired");
  if (!password) errors1.password = t("fieldRequired");
  else if (!pwRules.length || !pwRules.mix) errors1.password = t("passwordTooWeak");
  else if (!pwRules.personal) errors1.password = t("passwordPersonal");
  if (!confirmPassword) errors1.confirmPassword = t("fieldRequired");
  else if (password !== confirmPassword) errors1.confirmPassword = t("passwordsDontMatch");
  const step1Valid = Object.keys(errors1).length === 0;
  const err1 = (k: keyof FieldErrors) => (showErrors1 ? errors1[k] : undefined);

  const strength = passwordStrength(password, pwRulesMet);
  const strengthLabel = [t("strengthWeak"), t("strengthWeak"), t("strengthFair"), t("strengthGood"), t("strengthStrong")][strength];

  function continueFrom1() {
    setShowErrors1(true);
    if (!step1Valid) {
      const first = (Object.keys(errors1) as (keyof FieldErrors)[])[0];
      if (first) document.getElementById(first)?.focus();
      return;
    }
    setFormError("");
    setStep(2);
  }

  // ---------------------------------------------------------------- step 2
  const dobError = !age.valid
    ? { missing: t("dobMissing"), invalid: t("dobInvalid"), future: t("dobFuture"), implausible: t("dobImplausible") }[age.reason]
    : "";

  function continueFrom2() {
    setShowErrors2(true);
    if (ageBlocked || !age.valid) return;
    if (!age.eligible) {
      writeAgeBlock();
      setAgeBlocked(true);
      return;
    }
    setFormError("");
    setStep(3);
  }

  // ---------------------------------------------------------------- step 3
  function acceptPolicies(list: PublicPolicy[]) {
    setAcceptedVersions(list.map((p) => p.versionId));
    setAgree(true);
    setReviewOpen(false);
  }

  const canCreate = step1Valid && age.valid && age.eligible && !ageBlocked && acceptedVersions !== null && agree && !loading;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canCreate || !selectedCountry || !age.valid) return;
    setFormError("");
    setLoading(true);
    try {
      const res = await axios.post(
        `${API_BASE_URL}/auth/${social ? "social/register" : "register"}`,
        {
          ...(social ? { ticket: socialTicket } : {}),
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          username: username.trim(),
          email: email.trim().toLowerCase(),
          password,
          countryCode: selectedCountry.code,
          dateOfBirth: age.dateOfBirth,
          termsAccepted: true,
          acceptedPolicies: REQUIRED_POLICY_SLUGS,
          acceptedPolicyVersions: acceptedVersions ?? [],
          policyAcceptanceVersion: "policy-center",
          marketingEmails: age.ageGroup === "adult" && marketing,
        },
        { headers: { "Content-Type": "application/json", Accept: "application/json" }, timeout: 15000 },
      );
      const socialCode = (res.data as { socialCode?: string } | undefined)?.socialCode;
      if (social && socialCode) {
        // Signed in through the usual sign-in checks (two-factor etc.) on the Sign In page.
        navigate(withReturnTo(`/login?social_code=${encodeURIComponent(socialCode)}`), { replace: true });
        return;
      }
      window.alert(t("created"));
      navigate(withReturnTo("/login"), { replace: true });
    } catch (error: unknown) {
      if (!axios.isAxiosError(error) || !error.response) {
        setFormError(t("offline"));
        return;
      }
      const data = error.response.data as { code?: string; message?: unknown } | undefined;
      if (data?.code === "POLICIES_CHANGED") {
        setAcceptedVersions(null);
        setAgree(false);
        setFormError(t("policiesChanged"));
        void loadPolicies();
        return;
      }
      if (data?.code === "AGE_INELIGIBLE") {
        writeAgeBlock();
        setAgeBlocked(true);
        setStep(2);
        return;
      }
      const message = Array.isArray(data?.message) ? String(data?.message[0] ?? "") : typeof data?.message === "string" ? data.message : "";
      if (/email already exists/i.test(message)) setFormError(t("emailExists"));
      else setFormError(message || t("failed"));
    } finally {
      setLoading(false);
    }
  };

  function goBack() {
    if (step > 1) setStep((s) => (s - 1) as Step);
    else navigate(withReturnTo("/login"));
  }

  const stepNames = [t("stepName1"), t("stepName2"), t("stepName3")];
  const stepHints = [t("stepHint1"), t("stepHint2"), t("stepHint3")];
  const stepTitles = [t("step1Title"), t("step2Title"), t("step3Title")];
  const StepIcon = step === 1 ? User : step === 2 ? ShieldCheck : FileText;

  const ageGroups = [
    { group: "under_minimum", icon: Ban, title: t("ageUnder", { min: rules.minimumAge }), text: t("ageUnderText") },
    { group: "teen", icon: Users, title: t("ageTeen"), text: t("ageTeenText") },
    { group: "adult", icon: CircleCheck, title: t("ageAdult"), text: t("ageAdultText") },
  ] as const;

  const field = (id: keyof FieldErrors, label: string, input: ReactNode, help?: ReactNode) => (
    <div className="fk-su__field">
      <label htmlFor={id}>
        {label} <span className="fk-su__req" aria-hidden="true">*</span>
      </label>
      <div className={`fk-su__input${err1(id) ? " has-error" : ""}`}>{input}</div>
      {err1(id) ? (
        <p className="fk-su__err" id={`${id}-err`}>
          {err1(id)}
        </p>
      ) : help ? (
        <p className="fk-su__help">{help}</p>
      ) : null}
    </div>
  );

  // ================================================================== UI
  return (
    <div className="fk-su">
      {/* Brand rail (large screens) */}
      <aside className="fk-su__brand" aria-label="Fockis">
        <div className="fk-su__brand-logo">
          <img src="/brand/fockis-icon-96.png" srcSet="/brand/fockis-icon-96.png 1x, /brand/fockis-icon-192.png 2x" alt="" width={44} height={44} />
          <span>FOCKIS</span>
        </div>
        <p className="fk-su__brand-tag">{tGlobal("register.heroTitle")}</p>
        <ul className="fk-su__brand-list">
          {[
            { icon: Video, label: t("brandLive") },
            { icon: GraduationCap, label: t("brandAcademy") },
            { icon: ShoppingBag, label: t("brandShop") },
            { icon: Users, label: t("brandOrgs") },
            { icon: Briefcase, label: t("brandCareers") },
            { icon: Globe, label: t("brandStudio") },
          ].map(({ icon: Icon, label }) => (
            <li key={label}>
              <Icon size={20} aria-hidden="true" />
              {label}
            </li>
          ))}
        </ul>
        <p className="fk-su__brand-more">{t("brandMore")}</p>
        <div className="fk-su__brand-note">
          <strong>{tGlobal("register.connectedTitle")}</strong>
          <span>{tGlobal("register.connectedDescription")}</span>
        </div>
      </aside>

      <div className="fk-su__main">
        {/* Compact bar (tablet and phone) */}
        <div className="fk-su__bar">
          <button type="button" className="fk-su__icon-btn fk-su__bar-back" onClick={goBack} aria-label={t("goBack")}>
            <ArrowLeft size={22} />
          </button>
          <div className="fk-su__bar-logo">
            <img src="/brand/fockis-icon-96.png" alt="" width={30} height={30} />
            <span>FOCKIS</span>
          </div>
        </div>

        {/* One language picker: top right on desktop, inside the bar on smaller screens. */}
        <div className="fk-su__lang">
          <LanguageSelector />
        </div>

        <header className="fk-su__head">
          <div>
            <h1>{t("signupTitle")}</h1>
            <p>{t("signupSub")}</p>
          </div>
        </header>

        <ol className="fk-su__steps" aria-label={t("stepOf", { n: step })}>
          {stepNames.map((name, i) => {
            const n = i + 1;
            const state = n < step ? "is-done" : n === step ? "is-current" : "";
            return (
              <li key={name} className={state} aria-current={n === step ? "step" : undefined}>
                <span className="fk-su__step-num">{n < step ? <Check size={16} strokeWidth={3} /> : n}</span>
                <span className="fk-su__step-name">{name}</span>
              </li>
            );
          })}
        </ol>

        <div className="fk-su__grid">
          <section className="fk-su__card fk-su__form-card" aria-labelledby="fk-su-title">
            <div className="fk-su__card-head">
              <span className="fk-su__card-icon" aria-hidden="true">
                <StepIcon size={24} />
              </span>
              <div>
                <h2 id="fk-su-title">{stepTitles[step - 1]}</h2>
                <p>{stepHints[step - 1]}</p>
              </div>
            </div>

            {social && (
              <p className="fk-su__social-note" role="status">
                {ft("so_signupBanner", { provider: social.provider.charAt(0).toUpperCase() + social.provider.slice(1), email: social.email })}
              </p>
            )}

            {step === 1 ? (
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  continueFrom1();
                }}
              >
                <div className="fk-su__row">
                  {field(
                    "firstName",
                    t("firstName"),
                    <>
                      <User size={18} aria-hidden="true" />
                      <input id="firstName" type="text" placeholder={t("firstNamePh")} value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" maxLength={50} required aria-invalid={Boolean(err1("firstName"))} aria-describedby={err1("firstName") ? "firstName-err" : undefined} />
                    </>,
                  )}
                  {field(
                    "lastName",
                    t("lastName"),
                    <>
                      <User size={18} aria-hidden="true" />
                      <input id="lastName" type="text" placeholder={t("lastNamePh")} value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" maxLength={50} required aria-invalid={Boolean(err1("lastName"))} aria-describedby={err1("lastName") ? "lastName-err" : undefined} />
                    </>,
                  )}
                </div>
                <div className="fk-su__row">
                  {field(
                    "username",
                    t("username"),
                    <>
                      <AtSign size={18} aria-hidden="true" />
                      <input id="username" type="text" placeholder={t("usernamePh")} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={30} required aria-invalid={Boolean(err1("username"))} aria-describedby={err1("username") ? "username-err" : undefined} />
                    </>,
                    t("usernameHelp"),
                  )}
                  {field(
                    "email",
                    t("email"),
                    <>
                      <Mail size={18} aria-hidden="true" />
                      <input id="email" type="email" inputMode="email" placeholder={t("emailPh")} value={email} onChange={(e) => setEmail(e.target.value)} readOnly={Boolean(social)} autoComplete="email" maxLength={254} required aria-invalid={Boolean(err1("email"))} aria-describedby={err1("email") ? "email-err" : undefined} />
                    </>,
                  )}
                </div>
                {field(
                  "countryCode",
                  t("country"),
                  <>
                    <Flag size={18} aria-hidden="true" />
                    <select id="countryCode" value={countryCode} onChange={(e) => setCountryCode(e.target.value.toUpperCase())} autoComplete="country" required aria-invalid={Boolean(err1("countryCode"))}>
                      <option value="">{t("countrySelect")}</option>
                      {sortedCountries.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.flag} {c.name} ({c.callingCode})
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={18} aria-hidden="true" className="fk-su__chev" />
                  </>,
                  selectedCountry ? t("fockisIdNote", { example: `${selectedCountry.callingCode}-FK7H2K9A` }) : undefined,
                )}
                <div className="fk-su__row">
                  {field(
                    "password",
                    t("password"),
                    <>
                      <Lock size={18} aria-hidden="true" />
                      <input id="password" type={showPassword ? "text" : "password"} placeholder={t("passwordPh")} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" maxLength={100} required aria-invalid={Boolean(err1("password"))} aria-describedby="password-reqs" />
                      <button type="button" className="fk-su__eye" aria-label={showPassword ? t("hidePassword") : t("showPassword")} aria-pressed={showPassword} onClick={() => setShowPassword((v) => !v)}>
                        {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </>,
                  )}
                  {field(
                    "confirmPassword",
                    t("confirmPassword"),
                    <>
                      <Lock size={18} aria-hidden="true" />
                      <input id="confirmPassword" type={showConfirmPassword ? "text" : "password"} placeholder={t("confirmPasswordPh")} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" maxLength={100} required aria-invalid={Boolean(err1("confirmPassword"))} aria-describedby={err1("confirmPassword") ? "confirmPassword-err" : undefined} />
                      <button type="button" className="fk-su__eye" aria-label={showConfirmPassword ? t("hidePassword") : t("showPassword")} aria-pressed={showConfirmPassword} onClick={() => setShowConfirmPassword((v) => !v)}>
                        {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </>,
                  )}
                </div>

                <div className={`fk-su__strength is-${strength}`} aria-live="polite">
                  <div className="fk-su__strength-top">
                    <span>{t("strengthTitle")}</span>
                    {password ? <strong>{strengthLabel}</strong> : null}
                  </div>
                  <div className="fk-su__strength-bar" aria-hidden="true">
                    {[1, 2, 3, 4].map((n) => (
                      <span key={n} className={strength >= n ? "is-on" : ""} />
                    ))}
                  </div>
                </div>

                <div className="fk-su__reqs" id="password-reqs">
                  <ShieldCheck size={26} aria-hidden="true" className="fk-su__reqs-icon" />
                  <div>
                    <strong>{t("pwReqTitle")}</strong>
                    <ul>
                      {(
                        [
                          ["length", t("pwReqLength")],
                          ["mix", t("pwReqMix")],
                          ["personal", t("pwReqPersonal")],
                        ] as const
                      ).map(([k, label]) => (
                        <li key={k} className={pwRules[k] ? "is-met" : ""}>
                          {pwRules[k] ? <Check size={16} strokeWidth={3} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
                          {label}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <button type="submit" className="fk-su__primary">
                  {t("toStep2")} <ArrowRight size={20} aria-hidden="true" />
                </button>
              </form>
            ) : null}

            {step === 2 ? (
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  continueFrom2();
                }}
              >
                <div className="fk-su__field">
                  <label htmlFor="dateOfBirth">
                    {t("dob")} <span className="fk-su__req" aria-hidden="true">*</span>
                  </label>
                  <div className={`fk-su__input${showErrors2 && dobError && !ageBlocked ? " has-error" : ""}`}>
                    <CalendarDays size={18} aria-hidden="true" />
                    <input id="dateOfBirth" type="date" value={dateOfBirth} min={utcYearsAgo(120)} max={utcToday()} onChange={(e) => setDateOfBirth(e.target.value)} disabled={ageBlocked} required aria-invalid={Boolean(showErrors2 && dobError)} aria-describedby="dob-help" />
                  </div>
                  {showErrors2 && dobError && !ageBlocked ? (
                    <p className="fk-su__err" role="alert">
                      {dobError}
                    </p>
                  ) : (
                    <p className="fk-su__help" id="dob-help">
                      {t("dobHelp")}
                    </p>
                  )}
                </div>

                <p className="fk-su__info">
                  <Info size={18} aria-hidden="true" /> {t("minAgeInfo", { min: rules.minimumAge })}
                </p>

                {ageBlocked ? (
                  <div className="fk-su__blocked" role="alert">
                    <Ban size={22} aria-hidden="true" />
                    <p>{t("underBlocked", { min: rules.minimumAge })}</p>
                  </div>
                ) : (
                  <>
                    <p className="fk-su__types-title">
                      {t("accountType")} <span>{ageGroup ? t("accountTypeAuto") : t("enterDobFirst")}</span>
                    </p>
                    <div className="fk-su__types" role="group" aria-label={t("accountType")}>
                      {(
                        [
                          { group: "adult", icon: User, title: t("adultTitle"), text: t("adultText") },
                          { group: "teen", icon: GraduationCap, title: t("teenTitle"), text: t("teenText") },
                          { group: "under_minimum", icon: Ban, title: t("underTitle", { min: rules.minimumAge }), text: t("underText") },
                        ] as const
                      ).map(({ group, icon: Icon, title, text }) => {
                        const on = ageGroup === group;
                        return (
                          <div key={group} className={`fk-su__type fk-su__type--${group}${on ? " is-on" : ""}`} aria-current={on ? "true" : undefined}>
                            <span className="fk-su__type-icon" aria-hidden="true">
                              <Icon size={22} />
                            </span>
                            <span className="fk-su__type-text">
                              <strong>{title}</strong>
                              <span>{text}</span>
                            </span>
                            <span className="fk-su__type-mark" aria-hidden="true">
                              {on ? <Check size={14} strokeWidth={3} /> : null}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {isTeen ? (
                      <div className="fk-su__protections">
                        <strong>{t("teenProtectionsTitle")}</strong>
                        <ul>
                          {TEEN_PROTECTIONS.map((p) => (
                            <li key={p}>
                              <Check size={15} strokeWidth={3} aria-hidden="true" />
                              {t(`prot_${p}` as keyof AgeText)}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {ageGroup ? <p className="fk-su__help">{t("selfDeclared")}</p> : null}
                  </>
                )}

                <div className="fk-su__nav">
                  <button type="button" className="fk-su__secondary" onClick={() => setStep(1)}>
                    <ArrowLeft size={18} aria-hidden="true" /> {t("back")}
                  </button>
                  <button type="submit" className="fk-su__primary" disabled={ageBlocked}>
                    {t("toStep3")} <ArrowRight size={20} aria-hidden="true" />
                  </button>
                </div>
              </form>
            ) : null}

            {step === 3 ? (
              <form onSubmit={submit} noValidate>
                <button type="button" className="fk-su__review" onClick={() => setReviewOpen(true)} disabled={policiesLoading}>
                  <span className="fk-su__review-icon" aria-hidden="true">
                    <FileText size={22} />
                  </span>
                  <span className="fk-su__review-text">
                    <strong>{t("reviewRowTitle")}</strong>
                    <span>{policiesLoading ? t("loading") : policiesError ? policiesError : t("policiesCardText", { list: policies.map((p) => p.title).join(", ") })}</span>
                  </span>
                  <ChevronRight size={22} aria-hidden="true" />
                </button>
                {policiesError ? (
                  <button type="button" className="fk-su__link" onClick={() => void loadPolicies()}>
                    {t("retry")}
                  </button>
                ) : null}
                <p className={`fk-su__status${acceptedVersions ? " is-ok" : ""}`} aria-live="polite">
                  {acceptedVersions ? <CircleCheck size={16} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
                  {acceptedVersions ? t("accepted", { n: acceptedVersions.length }) : t("notReviewed")}
                </p>

                <label className="fk-su__check">
                  <input
                    type="checkbox"
                    checked={agree && acceptedVersions !== null}
                    onChange={(e) => {
                      if (!acceptedVersions) {
                        setReviewOpen(true);
                        return;
                      }
                      setAgree(e.target.checked);
                    }}
                    aria-describedby="agree-help"
                    required
                  />
                  <span>
                    {t("agreeLabel")} <span className="fk-su__req" aria-hidden="true">*</span>
                    {!acceptedVersions ? <small id="agree-help">{t("agreeNeedsReview")}</small> : null}
                  </span>
                </label>

                <label className={`fk-su__check fk-su__check--optional${isTeen ? " is-locked" : ""}`}>
                  <input type="checkbox" checked={marketing && !isTeen} onChange={(e) => setMarketing(e.target.checked)} disabled={isTeen} aria-describedby="marketing-help" />
                  <span>
                    {t("marketingLabel")}
                    <small id="marketing-help">{isTeen ? t("marketingTeen") : t("marketingHelp")}</small>
                  </span>
                </label>

                {formError ? (
                  <p className="fk-su__form-error" role="alert">
                    {formError}
                  </p>
                ) : null}

                <div className="fk-su__nav">
                  <button type="button" className="fk-su__secondary" onClick={() => setStep(2)} disabled={loading}>
                    <ArrowLeft size={18} aria-hidden="true" /> {t("back")}
                  </button>
                  <button type="submit" className="fk-su__primary" disabled={!canCreate}>
                    <UserPlus size={20} aria-hidden="true" /> {loading ? t("creating") : t("createAccount")}
                  </button>
                </div>
              </form>
            ) : null}

            <p className="fk-su__login fk-su__login--form">
              {t("haveAccount")} <Link to={withReturnTo("/login")}>{t("logIn")}</Link>
            </p>
          </section>

          <aside className="fk-su__side">
            <section className="fk-su__card fk-su__family" aria-labelledby="fk-su-family">
              <div className="fk-su__card-head">
                <span className="fk-su__card-icon" aria-hidden="true">
                  <Users size={24} />
                </span>
                <div>
                  <h2 id="fk-su-family">{t("familyTitle")}</h2>
                  <p>{t("familySub")}</p>
                </div>
              </div>
              <ul className="fk-su__family-list">
                {(
                  [
                    [UserCheck, t("familyItem1")],
                    [Lock, t("familyItem2")],
                    [MessageCircle, t("familyItem3")],
                    [BellOff, t("familyItem4")],
                    [Ban, t("familyItem5")],
                  ] as const
                ).map(([Icon, label]) => (
                  <li key={label}>
                    <Icon size={18} aria-hidden="true" />
                    {label}
                  </li>
                ))}
              </ul>
              {/* Both open the public Family & Child Safety page in a new tab, so this form keeps what was typed. */}
              <a className="fk-su__outline" href={FAMILY_PATH} target="_blank" rel="noreferrer">
                <BookOpen size={18} aria-hidden="true" /> {t("learnChildSafety")}
              </a>
              <a className="fk-su__outline fk-su__outline--solid" href={FAMILY_PATH} target="_blank" rel="noreferrer">
                <Users size={18} aria-hidden="true" /> {t("openFamilyCenter")}
              </a>
            </section>

            <section className="fk-su__card fk-su__ages" aria-labelledby="fk-su-ages">
              <div className="fk-su__card-head">
                <span className="fk-su__card-icon" aria-hidden="true">
                  <ShieldCheck size={24} />
                </span>
                <div>
                  <h2 id="fk-su-ages">{t("ageReqTitle")}</h2>
                  <p>{t("ageReqText", { min: rules.minimumAge })}</p>
                </div>
              </div>
              <ul className="fk-su__age-list">
                {ageGroups.map(({ group, icon: Icon, title, text }) => (
                  <li key={group} className={`fk-su__age fk-su__age--${group}${ageGroup === group ? " is-on" : ""}`}>
                    <Icon size={30} aria-hidden="true" />
                    <strong>{title}</strong>
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
            </section>

            <p className="fk-su__card fk-su__login">
              <Info size={18} aria-hidden="true" /> {t("haveAccount")} <Link to={withReturnTo("/login")}>{t("logIn")}</Link>
            </p>
          </aside>
        </div>
      </div>

      <PolicyReviewModal
        open={reviewOpen}
        language={language}
        policies={policies}
        loading={policiesLoading}
        error={policiesError}
        onRetry={() => void loadPolicies()}
        onCancel={() => setReviewOpen(false)}
        onAccept={acceptPolicies}
      />
    </div>
  );
}
