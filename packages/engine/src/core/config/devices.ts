// The phones and tablets the Applitools Ultrafast Grid can draw a page as (B-54), in the grid's
// own spelling. Core may not import the Applitools package, so the names are copied here from
// its DeviceName list (@applitools/eyes-playwright 1.56.1). test/applitools.test.ts keeps this
// copy equal to the installed package's list.

/** Every device name the grid knows. A config entry is matched in any case and spacing. */
export const APPLITOOLS_DEVICES: readonly string[] = [
  'iPhone 4', 'iPhone 5/SE', 'iPhone SE 3rd Gen', 'iPhone 6/7/8', 'iPhone 6/7/8 Plus', 'iPhone X',
  'iPhone 13 Mini', 'iPhone 14 Plus', 'iPhone 14 Pro', 'iPhone 15 Pro', 'BlackBerry Z30', 'Nexus 4',
  'Nexus 5', 'Nexus 5X', 'Nexus 6', 'Nexus 6P', 'Pixel 2', 'Pixel 2 XL', 'LG Optimus L70',
  'Nokia N9', 'Nokia Lumia 520', 'Microsoft Lumia 550', 'Microsoft Lumia 950', 'Galaxy S3',
  'Galaxy S III', 'Galaxy S5', 'Kindle Fire HDX', 'iPad Mini', 'iPad', 'iPad Pro', 'iPad 8th Gen',
  'iPad 10th Gen', 'iPad Mini 4th Gen', 'iPad Mini 6th Gen', 'Blackberry PlayBook', 'Nexus 10',
  'Nexus 7', 'Galaxy Note 3', 'Galaxy Note II', 'Galaxy Note 2', 'Galaxy S20', 'Galaxy S22',
  'Galaxy S21', 'Galaxy S21 Ultra', 'Galaxy S22 Ultra', 'Laptop with touch',
  'Laptop with HiDPI screen', 'Laptop with MDPI screen', 'iPhone XR', 'iPhone XS Max', 'iPhone XS',
  'Samsung Galaxy A5', 'Galaxy A5', 'Samsung Galaxy S8', 'Galaxy S8', 'LG G6', 'iPad Air 2',
  'iPad 6th Gen', 'iPhone 11', 'iPhone 11 Pro Max', 'iPhone 11 Pro', 'Galaxy S10', 'Galaxy S9 Plus',
  'Galaxy S9', 'Galaxy S10 Plus', 'Galaxy S8 Plus', 'Galaxy Note 10', 'Galaxy Note 10 Plus',
  'Galaxy Note 9', 'Galaxy Note 8', 'Galaxy Note 4', 'Galaxy Tab A SM-T510',
  'Galaxy Tab A7 SM-T500', 'Galaxy Tab S8', 'Galaxy Tab A8', 'Galaxy S23', 'Galaxy S23 Ultra',
  'Galaxy S25', 'Galaxy S25 Ultra', 'Galaxy A52s', 'Pixel 3', 'Pixel 3 XL', 'Pixel 4', 'Pixel 4 XL',
  'Pixel 5', 'Pixel 9', 'iPad 7th Gen', 'OnePlus 7T', 'OnePlus 7T Pro', 'Galaxy Tab S7',
  'Sony Xperia 10 II', 'Huawei Mate 50 Pro', 'Huawei Matepad 11', 'Huawei P30', 'Xiaomi Mi A3',
  'Huawei P40', 'Xiaomi Redmi Note 8', 'Xiaomi Mi Poco X3 Pro', 'Xiaomi Poco X3', 'Pixel 7',
  'iPhone 15', 'Galaxy S26',
];
