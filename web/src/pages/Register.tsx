import { FOCKIS_API_URL } from "../config/fockisConfig";



import "../styles/Register.scss";
import "../features/age-assurance/RegisterWizard.scss";



import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";



import {

  Link,

  useNavigate,

} from "react-router-dom";



import axios from "axios";
import { withReturnTo } from "../utils/returnTo";
import { useFockisTranslation } from "../i18n/useFockisTranslation";
import LanguageSelector from "../i18n/components/LanguageSelector";
import { ageText, type AgeText } from "../features/age-assurance/ageI18n";
import { TEEN_PROTECTIONS, checkAge, rulesFor } from "../features/age-assurance/ageRules";
import PolicyReviewModal from "../features/user-policy/components/PolicyReviewModal";
import { policyCenterApi, type PublicPolicy } from "../features/user-policy/api/policyCenterApi";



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
// REGISTER (three steps: account → age → policies)
// ============================================================================

type Step = 1 | 2 | 3;
type FieldErrors = Partial<Record<"firstName" | "lastName" | "username" | "email" | "countryCode" | "password" | "confirmPassword", string>>;

/** Kept for this browser session once someone under the minimum age continues. */
const AGE_BLOCK_KEY = "fockis_signup_age_block";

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

function passwordChecks(password: string) {
  return {
    length: password.length >= 12,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    digit: /[0-9]/.test(password),
    special: /[^A-Za-z0-9]/.test(password),
  };
}

function passwordStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  const c = passwordChecks(password);
  const met = Object.values(c).filter(Boolean).length;
  if (met === 5) return password.length >= 16 ? 4 : 3;
  return met >= 4 ? 2 : 1;
}

function utcToday() {
  return new Date().toISOString().slice(0, 10);
}

function utcYearsAgo(years: number) {
  const d = new Date();
  return `${d.getUTCFullYear() - years}-01-01`;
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
  const [countrySearch, setCountrySearch] = useState("");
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

  const selectedCountry = useMemo<Country | null>(() => COUNTRIES.find((c) => c.code === countryCode) ?? null, [countryCode]);

  const filteredCountries = useMemo(() => {
    const query = countrySearch.trim().toLowerCase();
    if (!query) return COUNTRIES;
    const normalizedQuery = query.replace(/\s+/g, "");
    return COUNTRIES.filter((country) => {
      const name = country.name.toLowerCase();
      return (
        name.replace(/\s+/g, "").startsWith(normalizedQuery) ||
        name.startsWith(query) ||
        country.code.toLowerCase().startsWith(query) ||
        country.callingCode.toLowerCase().startsWith(query)
      );
    });
  }, [countrySearch]);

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

  // ---------------------------------------------------------------- step 1
  const errors1: FieldErrors = {};
  if (!firstName.trim()) errors1.firstName = t("fieldRequired");
  if (!lastName.trim()) errors1.lastName = t("fieldRequired");
  if (!username.trim()) errors1.username = t("fieldRequired");
  else if (!/^[a-z0-9._]{3,30}$/i.test(username.trim())) errors1.username = t("usernameInvalid");
  if (!email.trim()) errors1.email = t("fieldRequired");
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors1.email = t("emailInvalid");
  if (!countryCode) errors1.countryCode = t("fieldRequired");
  const checks = passwordChecks(password);
  if (!password) errors1.password = t("fieldRequired");
  else if (!Object.values(checks).every(Boolean)) errors1.password = t("passwordTooWeak");
  if (!confirmPassword) errors1.confirmPassword = t("fieldRequired");
  else if (password !== confirmPassword) errors1.confirmPassword = t("passwordsDontMatch");
  const step1Valid = Object.keys(errors1).length === 0;
  const err1 = (k: keyof FieldErrors) => (showErrors1 ? errors1[k] : undefined);

  const strength = passwordStrength(password);
  const strengthLabel = [t("strengthWeak"), t("strengthWeak"), t("strengthFair"), t("strengthGood"), t("strengthStrong")][strength];

  function continueFrom1() {
    setShowErrors1(true);
    if (!step1Valid) return;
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
      await axios.post(
        `${API_BASE_URL}/auth/register`,
        {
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

  const policyList = policies.map((p) => p.title).join(", ");

  // ================================================================== UI
  return (
    <div className="register-page fk-reg">
      {/* LEFT PANEL (brand) */}
      <div className="auth-panel">
        <div className="auth-panel__top">
          <div className="wordmark">
            <img className="wordmark__logo" src="/brand/fockis-icon-96.png" srcSet="/brand/fockis-icon-96.png 1x, /brand/fockis-icon-192.png 2x" alt="" width={44} height={44} />
            <span className="wordmark__brand">FOCKIS</span>
          </div>
        </div>
        <div className="auth-panel__hero">
          <p className="auth-panel__eyebrow">{tGlobal("register.heroTitle")}</p>
          <h1>{tGlobal("register.heroHeading")}</h1>
          <p className="auth-panel__body">{tGlobal("register.heroDescription")}</p>
        </div>
        <div className="ecosystem">
          <div className="ecosystem__label">{tGlobal("register.exploreFockis")}</div>
          <div className="constellation">
            {[
              { icon: <IconUsers />, key: "register.social" },
              { icon: <IconStore />, key: "register.marketplace" },
              { icon: <IconBuilding />, key: "register.realEstate" },
              { icon: <IconBriefcase />, key: "register.careers" },
              { icon: <IconCap />, key: "register.academy" },
            ].map((n) => (
              <div className="node" key={n.key}>
                <div className="node__dot">{n.icon}</div>
                <div className="node__label">{tGlobal(n.key)}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="trust-note">
          <strong>{tGlobal("register.connectedTitle")}</strong>
          <span>{tGlobal("register.connectedDescription")}</span>
        </div>
      </div>

      {/* RIGHT PANEL (form) */}
      <div className="form-panel">
        <div className="form-panel__wrap">
          <div className="fk-reg__lang">
            <LanguageSelector />
          </div>

          <div className="fk-reg__progress" aria-label={t("stepOf", { n: step })}>
            <p className="fk-reg__step-label">{t("stepOf", { n: step })}</p>
            <ol className="fk-reg__dots">
              {[1, 2, 3].map((n) => (
                <li key={n} className={n < step ? "is-done" : n === step ? "is-current" : ""} aria-current={n === step ? "step" : undefined}>
                  <span>{n < step ? <IconCheck /> : n}</span>
                </li>
              ))}
            </ol>
          </div>

          {step === 1 ? (
            <section aria-labelledby="fk-reg-s1">
              <div className="form-header">
                <h2 id="fk-reg-s1">{t("step1Title")}</h2>
                <p className="form-header__sub">{t("step1Sub")}</p>
              </div>
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  continueFrom1();
                }}
              >
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="firstName">
                      {t("firstName")} <span className="fk-reg__req" aria-hidden="true">*</span>
                    </label>
                    <div className={`input-shell${err1("firstName") ? " has-error" : ""}`}>
                      <span className="input-shell__icon" aria-hidden="true"><IconUser /></span>
                      <input id="firstName" type="text" placeholder={t("firstNamePh")} value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" maxLength={50} required aria-invalid={Boolean(err1("firstName"))} aria-describedby={err1("firstName") ? "firstName-err" : undefined} />
                    </div>
                    {err1("firstName") ? <p className="fk-reg__err" id="firstName-err">{err1("firstName")}</p> : null}
                  </div>
                  <div className="field">
                    <label htmlFor="lastName">
                      {t("lastName")} <span className="fk-reg__req" aria-hidden="true">*</span>
                    </label>
                    <div className={`input-shell${err1("lastName") ? " has-error" : ""}`}>
                      <span className="input-shell__icon" aria-hidden="true"><IconUser /></span>
                      <input id="lastName" type="text" placeholder={t("lastNamePh")} value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" maxLength={50} required aria-invalid={Boolean(err1("lastName"))} aria-describedby={err1("lastName") ? "lastName-err" : undefined} />
                    </div>
                    {err1("lastName") ? <p className="fk-reg__err" id="lastName-err">{err1("lastName")}</p> : null}
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="username">
                    {t("username")} <span className="fk-reg__req" aria-hidden="true">*</span>
                  </label>
                  <div className={`input-shell${err1("username") ? " has-error" : ""}`}>
                    <span className="input-shell__icon fk-reg__at" aria-hidden="true">@</span>
                    <input id="username" type="text" placeholder={t("usernamePh")} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={30} required aria-invalid={Boolean(err1("username"))} aria-describedby="username-help" />
                  </div>
                  <p className={err1("username") ? "fk-reg__err" : "fk-reg__help"} id="username-help">{err1("username") || t("usernameHelp")}</p>
                </div>

                <div className="field">
                  <label htmlFor="email">
                    {t("email")} <span className="fk-reg__req" aria-hidden="true">*</span>
                  </label>
                  <div className={`input-shell${err1("email") ? " has-error" : ""}`}>
                    <span className="input-shell__icon" aria-hidden="true"><IconMail /></span>
                    <input id="email" type="email" inputMode="email" placeholder={t("emailPh")} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={254} required aria-invalid={Boolean(err1("email"))} aria-describedby={err1("email") ? "email-err" : undefined} />
                  </div>
                  {err1("email") ? <p className="fk-reg__err" id="email-err">{err1("email")}</p> : null}
                </div>

                <div className="field">
                  <label htmlFor="countryCode">
                    {t("country")} <span className="fk-reg__req" aria-hidden="true">*</span>
                  </label>
                  <div className="input-shell fk-reg__country-search">
                    <span className="input-shell__icon" aria-hidden="true"><IconSearch /></span>
                    <input type="search" placeholder={t("countrySearch")} aria-label={t("countrySearch")} value={countrySearch} onChange={(e) => setCountrySearch(e.target.value)} autoComplete="off" />
                  </div>
                  <div className={`input-shell country-select-shell${err1("countryCode") ? " has-error" : ""}`}>
                    <span className="input-shell__icon country-select-icon" aria-hidden="true"><IconGlobe /></span>
                    <select className="country-select" id="countryCode" value={countryCode} onChange={(e) => { setCountryCode(e.target.value.toUpperCase()); setCountrySearch(""); }} required aria-invalid={Boolean(err1("countryCode"))}>
                      <option value="">{countrySearch ? t("countryMatch") : t("countrySelect")}</option>
                      {filteredCountries.map((country) => (
                        <option key={country.code} value={country.code}>
                          {country.flag} {country.name} ({country.callingCode})
                        </option>
                      ))}
                    </select>
                  </div>
                  {countrySearch ? <p className="fk-reg__help">{t("countriesFound", { n: filteredCountries.length })}</p> : null}
                  {err1("countryCode") ? <p className="fk-reg__err">{err1("countryCode")}</p> : null}
                  {selectedCountry ? <p className="fk-reg__note">{t("fockisIdNote", { example: `${selectedCountry.callingCode}-FK7H2K9A` })}</p> : null}
                </div>

                <div className="field">
                  <label htmlFor="password">
                    {t("password")} <span className="fk-reg__req" aria-hidden="true">*</span>
                  </label>
                  <div className={`input-shell${err1("password") ? " has-error" : ""}`}>
                    <span className="input-shell__icon" aria-hidden="true"><IconLock /></span>
                    <input id="password" type={showPassword ? "text" : "password"} placeholder={t("passwordPh")} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" maxLength={100} required aria-invalid={Boolean(err1("password"))} aria-describedby="password-rules password-strength" />
                    <button type="button" className="toggle-visibility" aria-label={showPassword ? t("hidePassword") : t("showPassword")} aria-pressed={showPassword} onClick={() => setShowPassword((v) => !v)}>
                      {showPassword ? <IconEyeOff /> : <IconEye />}
                    </button>
                  </div>
                  {password ? (
                    <div className={`fk-reg__strength is-${strength}`} id="password-strength" aria-live="polite">
                      <span className="fk-reg__strength-bar" aria-hidden="true"><span /></span>
                      <span>{t("strength", { level: strengthLabel })}</span>
                    </div>
                  ) : null}
                  <ul className="fk-reg__rules" id="password-rules">
                    <li className={err1("password") ? "is-error" : Object.values(checks).every(Boolean) ? "is-met" : ""}>{err1("password") || t("passwordRules")}</li>
                  </ul>
                </div>

                <div className="field">
                  <label htmlFor="confirmPassword">
                    {t("confirmPassword")} <span className="fk-reg__req" aria-hidden="true">*</span>
                  </label>
                  <div className={`input-shell${err1("confirmPassword") ? " has-error" : ""}`}>
                    <span className="input-shell__icon" aria-hidden="true"><IconLock /></span>
                    <input id="confirmPassword" type={showConfirmPassword ? "text" : "password"} placeholder={t("confirmPasswordPh")} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" maxLength={100} required aria-invalid={Boolean(err1("confirmPassword"))} aria-describedby={err1("confirmPassword") ? "confirm-err" : undefined} />
                    <button type="button" className="toggle-visibility" aria-label={showConfirmPassword ? t("hidePassword") : t("showPassword")} aria-pressed={showConfirmPassword} onClick={() => setShowConfirmPassword((v) => !v)}>
                      {showConfirmPassword ? <IconEyeOff /> : <IconEye />}
                    </button>
                  </div>
                  {err1("confirmPassword") ? <p className="fk-reg__err" id="confirm-err">{err1("confirmPassword")}</p> : null}
                </div>

                <button type="submit" className="btn-primary fk-reg__next">
                  <span className="btn-label">{t("continue")} ›</span>
                </button>
              </form>
            </section>
          ) : null}

          {step === 2 ? (
            <section aria-labelledby="fk-reg-s2">
              <div className="form-header">
                <h2 id="fk-reg-s2">{t("step2Title")}</h2>
                <p className="form-header__sub">{t("step2Sub")}</p>
              </div>
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  continueFrom2();
                }}
              >
                <div className="field">
                  <label htmlFor="dateOfBirth">
                    {t("dob")} <span className="fk-reg__req" aria-hidden="true">*</span>
                  </label>
                  <div className={`input-shell input-shell--plain${showErrors2 && dobError ? " has-error" : ""}`}>
                    <input id="dateOfBirth" type="date" value={dateOfBirth} min={utcYearsAgo(120)} max={utcToday()} onChange={(e) => setDateOfBirth(e.target.value)} disabled={ageBlocked} required aria-invalid={Boolean(showErrors2 && dobError)} aria-describedby="dob-help dob-err" />
                  </div>
                  <p className="fk-reg__help" id="dob-help">{t("dobHelp")}</p>
                  {showErrors2 && dobError && !ageBlocked ? <p className="fk-reg__err" id="dob-err" role="alert">{dobError}</p> : null}
                </div>

                <p className="fk-reg__info">
                  <IconInfo /> {t("minAgeInfo", { min: rules.minimumAge })}
                </p>

                {ageBlocked ? (
                  <div className="fk-reg__blocked" role="alert">
                    <IconBan />
                    <p>{t("underBlocked", { min: rules.minimumAge })}</p>
                  </div>
                ) : (
                  <>
                    <div className="fk-reg__types" role="group" aria-label={t("accountType")}>
                      <p className="fk-reg__types-title">
                        {t("accountType")} <span>{ageGroup ? t("accountTypeAuto") : t("enterDobFirst")}</span>
                      </p>
                      {(
                        [
                          { group: "adult", icon: <IconUser />, title: t("adultTitle"), text: t("adultText") },
                          { group: "teen", icon: <IconCap />, title: t("teenTitle"), text: t("teenText") },
                          { group: "under_minimum", icon: <IconBan />, title: t("underTitle", { min: rules.minimumAge }), text: t("underText") },
                        ] as const
                      ).map((o) => {
                        const on = ageGroup === o.group;
                        return (
                          <div key={o.group} className={`fk-reg__type fk-reg__type--${o.group}${on ? " is-on" : ""}`} aria-current={on ? "true" : undefined}>
                            <span className="fk-reg__type-icon" aria-hidden="true">{o.icon}</span>
                            <span className="fk-reg__type-text">
                              <strong>{o.title}</strong>
                              <span>{o.text}</span>
                            </span>
                            <span className="fk-reg__type-mark" aria-hidden="true">{on ? <IconCheck /> : null}</span>
                          </div>
                        );
                      })}
                    </div>

                    {isTeen ? (
                      <div className="fk-reg__protections">
                        <strong>{t("teenProtectionsTitle")}</strong>
                        <ul>
                          {TEEN_PROTECTIONS.map((p) => (
                            <li key={p}>{t(`prot_${p}` as keyof AgeText)}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {ageGroup ? <p className="fk-reg__help">{t("selfDeclared")}</p> : null}
                  </>
                )}

                <div className="fk-reg__nav">
                  <button type="button" className="fk-reg__back" onClick={() => setStep(1)}>
                    ‹ {t("back")}
                  </button>
                  <button type="submit" className="btn-primary fk-reg__next" disabled={ageBlocked}>
                    <span className="btn-label">{t("continue")} ›</span>
                  </button>
                </div>
              </form>
            </section>
          ) : null}

          {step === 3 ? (
            <section aria-labelledby="fk-reg-s3">
              <div className="form-header">
                <h2 id="fk-reg-s3">{t("step3Title")}</h2>
                <p className="form-header__sub">{t("step3Sub")}</p>
              </div>
              <form onSubmit={submit} noValidate>
                <div className="fk-reg__policy-card">
                  <span className="fk-reg__policy-icon" aria-hidden="true"><IconShield /></span>
                  <div>
                    <strong>{t("policiesCardTitle")}</strong>
                    {policiesLoading ? (
                      <p role="status">{t("loading")}</p>
                    ) : policiesError ? (
                      <p className="fk-reg__err" role="alert">
                        {policiesError}{" "}
                        <button type="button" className="fk-reg__link" onClick={() => void loadPolicies()}>{t("retry")}</button>
                      </p>
                    ) : (
                      <p>{t("policiesCardText", { list: policyList })}</p>
                    )}
                    <button type="button" className="fk-reg__review" onClick={() => setReviewOpen(true)} disabled={policiesLoading}>
                      {t("reviewLink")} <IconExternal />
                    </button>
                    <p className={`fk-reg__status${acceptedVersions ? " is-ok" : ""}`} aria-live="polite">
                      {acceptedVersions ? <IconCheck /> : null}
                      {acceptedVersions ? t("accepted", { n: acceptedVersions.length }) : t("notReviewed")}
                    </p>
                  </div>
                </div>

                <label className={`fk-reg__check${!acceptedVersions ? " is-locked" : ""}`}>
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
                    {t("agreeLabel")} <span className="fk-reg__req" aria-hidden="true">*</span>
                    {!acceptedVersions ? <small id="agree-help">{t("agreeNeedsReview")}</small> : null}
                  </span>
                </label>

                <hr className="fk-reg__sep" />

                <label className={`fk-reg__check fk-reg__check--optional${isTeen ? " is-locked" : ""}`}>
                  <input type="checkbox" checked={marketing && !isTeen} onChange={(e) => setMarketing(e.target.checked)} disabled={isTeen} aria-describedby="marketing-help" />
                  <span>
                    {t("marketingLabel")}
                    <small id="marketing-help">{isTeen ? t("marketingTeen") : t("marketingHelp")}</small>
                  </span>
                </label>

                {formError ? (
                  <p className="fk-reg__form-error" role="alert">{formError}</p>
                ) : null}

                <div className="fk-reg__nav">
                  <button type="button" className="fk-reg__back" onClick={() => setStep(2)} disabled={loading}>
                    ‹ {t("back")}
                  </button>
                  <button type="submit" className={`btn-primary fk-reg__next${loading ? " is-loading" : ""}`} disabled={!canCreate}>
                    <span className="spinner" />
                    <span className="btn-label">{t("createAccount")}</span>
                    <span className="loading-label">{t("creating")}</span>
                  </button>
                </div>
              </form>
            </section>
          ) : null}

          <p className="login-link">
            {t("haveAccount")} <Link to={withReturnTo("/login")}>{t("logIn")}</Link>
          </p>

          <ul className="fk-reg__tiles">
            <li>
              <IconShield />
              <div>
                <strong>{t("tileAgeTitle")}</strong>
                <span>{t("tileAgeText", { min: rules.minimumAge })}</span>
              </div>
            </li>
            <li>
              <IconLock />
              <div>
                <strong>{t("tileSafetyTitle")}</strong>
                <span>{t("tileSafetyText")}</span>
              </div>
            </li>
            <li>
              <IconDoc />
              <div>
                <strong>{t("tilePoliciesTitle")}</strong>
                <span>{t("tilePoliciesText")}</span>
              </div>
            </li>
          </ul>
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

// ============================================================================
// ICONS
// ============================================================================

function IconCheck() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function IconInfo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4M12 8h.01" />
    </svg>
  );
}

function IconBan() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="m4.9 4.9 14.2 14.2" />
    </svg>
  );
}

function IconShield() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function IconDoc() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </svg>
  );
}

function IconExternal() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 17 17 7M8 7h9v9" />
    </svg>
  );
}


// ============================================================================



function IconSearch() {

  return (

    <svg

      viewBox="0 0 24 24"

      fill="none"

      stroke="currentColor"

      strokeWidth={2}

      strokeLinecap="round"

      strokeLinejoin="round"

      aria-hidden="true"

    >

      <circle

        cx="11"

        cy="11"

        r="7"

      />



      <path d="m20 20-3.5-3.5" />

    </svg>

  );

}



function IconUser() {

  return (

    <svg

      viewBox="0 0 24 24"

      fill="none"

      stroke="currentColor"

      strokeWidth={2}

      strokeLinecap="round"

      strokeLinejoin="round"

      aria-hidden="true"

    >

      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />



      <circle

        cx="12"

        cy="7"

        r="4"

      />

    </svg>

  );

}



function IconMail() {

  return (

    <svg

      viewBox="0 0 24 24"

      fill="none"

      stroke="currentColor"

      strokeWidth={2}

      strokeLinecap="round"

      strokeLinejoin="round"

      aria-hidden="true"

    >

      <rect

        x="2"

        y="4"

        width="20"

        height="16"

        rx="2"

      />



      <path d="m22 6-10 7L2 6" />

    </svg>

  );

}



function IconGlobe() {

  return (

    <svg

      viewBox="0 0 24 24"

      fill="none"

      stroke="currentColor"

      strokeWidth={2}

      strokeLinecap="round"

      strokeLinejoin="round"

      aria-hidden="true"

    >

      <circle

        cx="12"

        cy="12"

        r="10"

      />



      <line

        x1="2"

        y1="12"

        x2="22"

        y2="12"

      />



      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10A15.3 15.3 0 0 1 12 2Z" />

    </svg>

  );

}



function IconLock() {

  return (

    <svg

      viewBox="0 0 24 24"

      fill="none"

      stroke="currentColor"

      strokeWidth={2}

      strokeLinecap="round"

      strokeLinejoin="round"

      aria-hidden="true"

    >

      <rect

        x="3"

        y="11"

        width="18"

        height="11"

        rx="2"

      />



      <path d="M7 11V7a5 5 0 0 1 10 0v4" />

    </svg>

  );

}



function IconEye() {

  return (

    <svg

      viewBox="0 0 24 24"

      fill="none"

      stroke="currentColor"

      strokeWidth={2}

      strokeLinecap="round"

      strokeLinejoin="round"

      aria-hidden="true"

    >

      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />



      <circle

        cx="12"

        cy="12"

        r="3"

      />

    </svg>

  );

}



function IconEyeOff() {

  return (

    <svg

      viewBox="0 0 24 24"

      fill="none"

      stroke="currentColor"

      strokeWidth={2}

      strokeLinecap="round"

      strokeLinejoin="round"

      aria-hidden="true"

    >

      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-6.5 0-10-7-10-7a18.6 18.6 0 0 1 4.22-5.06" />



      <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c6.5 0 10 7 10 7a18.6 18.6 0 0 1-2.16 3.19" />



      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />



      <line

        x1="2"

        y1="2"

        x2="22"

        y2="22"

      />

    </svg>

  );

}



function IconUsers() {

  return (

    <svg

      viewBox="0 0 24 24"

      fill="none"

      stroke="currentColor"

      strokeWidth={2}

      strokeLinecap="round"

      strokeLinejoin="round"

      aria-hidden="true"

    >

      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />



      <circle

        cx="9"

        cy="7"

        r="4"

      />



      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />



      <path d="M16 3.13a4 4 0 0 1 0 7.75" />

    </svg>

  );

}



function IconStore() {

  return (

    <svg

      viewBox="0 0 24 24"

      fill="none"

      stroke="currentColor"

      strokeWidth={2}

      strokeLinecap="round"

      strokeLinejoin="round"

      aria-hidden="true"

    >

      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />



      <path d="M3 6h18" />



      <path d="M16 10a4 4 0 0 1-8 0" />

    </svg>

  );

}



function IconBuilding() {

  return (

    <svg

      viewBox="0 0 24 24"

      fill="none"

      stroke="currentColor"

      strokeWidth={2}

      strokeLinecap="round"

      strokeLinejoin="round"

      aria-hidden="true"

    >

      <path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" />



      <path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />



      <path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />

    </svg>

  );

}



function IconBriefcase() {

  return (

    <svg

      viewBox="0 0 24 24"

      fill="none"

      stroke="currentColor"

      strokeWidth={2}

      strokeLinecap="round"

      strokeLinejoin="round"

      aria-hidden="true"

    >

      <rect

        x="2"

        y="7"

        width="20"

        height="14"

        rx="2"

      />



      <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />

    </svg>

  );

}



function IconCap() {

  return (

    <svg

      viewBox="0 0 24 24"

      fill="none"

      stroke="currentColor"

      strokeWidth={2}

      strokeLinecap="round"

      strokeLinejoin="round"

      aria-hidden="true"

    >

      <path d="M22 10 12 5 2 10l10 5 10-5Z" />



      <path d="M6 12v5c0 1.5 2.5 3 6 3s6-1.5 6-3v-5" />

    </svg>

  );

}
